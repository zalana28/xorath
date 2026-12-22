import { cluster, scope, reconcile, withImage } from "./infra.mjs";
import { gateway, lease } from "./gateway.mjs";
import { transfer } from "./cutover.mjs";
import { schema, digest } from "./policy.mjs";
import {
  price,
  probes,
  profiles,
  fixture,
  state,
  ms,
  diagnose,
  strategies,
  failures,
  assess,
  elect,
  BASE,
} from "./contract.mjs";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  unlinkSync,
  renameSync,
  existsSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
const [model, dir, count = "1", first = "1"] = process.argv.slice(2);
const read = (f) => JSON.parse(readFileSync(f));
const save = (f, data) => {
  writeFileSync(f + ".new", JSON.stringify(data), { mode: 0o600, flush: true });
  renameSync(f + ".new", f);
};
const infer = model.endsWith(".gguf");
assert(
  dir &&
    Number.isInteger(+count) &&
    +count > 0 &&
    +count <= 30 &&
    Number.isInteger(+first) &&
    +first >= 1,
);
assert(process.env.FORKLINE_LAB === "isolated");
for (const n of ["IMMORTAL_PORT", "IMMORTAL_UPSTREAM"])
  assert(+process.env[n] >= 1024 && +process.env[n] <= 65535);
mkdirSync(dir, { recursive: true, mode: 0o700 });
async function run(seed, base) {
  const t = performance.now(),
    f = fixture(seed),
    session = scope(dir + "/session");
  const x = await cluster(base, session, f.code),
    { rpc, c, signal } = x;
  const r = {
    seed,
    session,
    started: new Date().toISOString(),
    profile: profiles[f.kind],
    image: process.env.VIRTAX_IMAGE,
  };
  const log = (...s) => console.log(seed, ms(t), ...s);
  const emit = (info) => {
    if (process.connected) process.send(info);
  };
  const work = dir + "/" + session;
  mkdirSync(work, { mode: 0o700 });
  let g;
  try {
    const { vm } = await x.boot();
    const token = randomUUID();
    g = await gateway(
      work + "/queue.sqlite",
      seed,
      Number(process.env.IMMORTAL_GATEWAY || 0),
      process.env.IMMORTAL_EDGE_KEY,
    );
    const init = await rpc(vm, "seed", {
      rows: f.stored,
      machine: vm.id,
      token,
      schema,
    });
    r.source = { machine: vm.id, commitment: init.reply.commitment };
    r.port = await x.route(vm);
    await x.ready(vm, token);
    r.incident = await x.request("/audit", token);
    assert.equal(r.incident.digest, state(f.stored));
    const begin = performance.now();
    g.set("diagnose");
    const d = (await rpc(vm, "diagnose", { probes: probes(seed) })).reply;
    r.diagnosis = diagnose(
      d.records,
      f.released,
      d.observed,
      seed,
      d.modules,
      d.logs,
    );
    assert(r.diagnosis.scope);
    if (infer) {
      const code = {};
      for (const [i, key] of ["fee", "total"].entries()) {
        code[key] = Buffer.from(
          await c.machine.fs.read(vm, "/experiment/" + key + ".mjs"),
        ).toString();
        assert.equal(digest(code[key]), d.modules[i]);
      }
      const failures = d.observed
        .filter((row) => digest(row) !== digest(price(row)))
        .slice(0, 3);
      const observed = {
        machine: vm.id,
        code,
        failures,
        fields: r.diagnosis.fields,
      };
      save(work + "/observed.json", observed);
      r.observed = observed;
    }
    await rpc(vm, "fence");
    const p = await x.capture(vm);
    r.point = p.id;
    log("point", p.id, r.profile, r.diagnosis.scope, r.diagnosis.ids.length);
    emit({ point: p.id, damaged: r.diagnosis.ids.length });
    const pool = infer ? work + "/model" : model;
    if (infer) {
      g.set("inference");
      const at = performance.now();
      const subprocess = fork(
        "./generate.mjs",
        [model, pool, work + "/observed.json"],
        { stdio: ["ignore", "inherit", "inherit", "ipc"] },
      );
      const [exit] = await once(subprocess, "exit");
      assert.equal(exit, 0);
      r.inferenceMs = ms(at);
      log("live inference", r.inferenceMs);
    }
    const plans = strategies(read(pool + "/patch.json").proposals);
    r.proposal = digest(plans);
    const desired = state(f.released);
    g.set("trials");
    const group = performance.now();
    async function trial(plan) {
      const startMs = ms(group);
      const { vm: branch, network, disk } = await x.open(p);
      const runningMs = ms(group);
      const { events, reply } = await rpc(branch, "trial", {
        ...plan,
        machine: branch.id,
        probes: probes(seed),
        ids: r.diagnosis.ids,
      });
      assert.deepEqual(
        events.map((e) => e.moment),
        ["before-capture", "after-start-from-point"],
      );
      assert.equal(digest(reply.memory), r.source.commitment);
      assert.equal(reply.machine, branch.id);
      assert.deepEqual(
        reply.modules,
        ["fee", "total"].map((k) => digest((plan.code || f.code)[k])),
      );
      const failed = reply.failure
        ? probes(seed).length
        : failures(reply.observed, seed);
      const reasons = assess(
        { ...reply, failed },
        r.incident.digest,
        desired,
        r.diagnosis,
        seed,
      );
      const report = {
        name: plan.name,
        network,
        disk,
        startMs,
        runningMs,
        finishedMs: ms(group),
        events,
        ...reply,
        failed,
        reasons,
        edits: (plan.code ? 2 : 0) + (plan.sql?.length || 0),
      };
      emit({
        trial: {
          name: report.name,
          metrics: report.metrics,
          ms: ms(group),
          reasons,
        },
      });
      log(plan.name, branch.id, reasons.join(", ") || "eligible");
      if (reasons.length) await c.machine.pause(branch, { wait: true, signal });
      return { vm: branch, token: randomUUID(), report, plan };
    }
    const settled = await Promise.allSettled(plans.map(trial));
    const tests = settled.map((v) => {
      if (v.status !== "fulfilled") throw v.reason;
      return v.value;
    });
    r.trials = tests.map((t) => t.report);
    const best = elect(r.trials);
    r.rejectAll = elect(r.trials.filter((t) => t.reasons.length)) === null;
    if (!best) {
      const original = (await c.port.get(r.port.id)).to.machine;
      assert.equal(original, r.source.machine);
      const receipt = await g.finish();
      save(dir + "/refused.json", {
        ...r,
        original,
        gateway: receipt,
        queueDigest: digest(g.rows()),
      });
      throw Error("No verified repair. Keep queue and abort promotion.");
    }
    r.winner = best.name;
    const primary = tests.find((t) => t.report === best);
    // An independent eighth restore must reproduce the elected patch.
    const backup = await trial(primary.plan);
    r.replica = backup.report;
    assert.equal(backup.report.reasons.length, 0);
    const expected = (rows) => state([...f.released, ...rows.map(price)]);
    const replay = async (target, rows) => {
      const a = (await rpc(target.vm, "replay", { rows })).reply;
      assert.equal(a.inserted, rows.length);
    };
    g.set("stage");
    const initial = g.rows();
    r.watermark = initial.length;
    await Promise.all(
      [primary, backup].map(async (t) => {
        await rpc(t.vm, "stage", { token: t.token, digest: desired });
        await replay(t, initial);
      }),
    );
    r.promotion = await transfer(x, null, primary, expected(initial));
    r.recoveryMs = ms(begin);
    log("promoted", best.name, r.recoveryMs);
    g.set("active");
    const drain = async (t, offset) => {
      const rows = g.rows();
      assert(rows.length > offset);
      const send = (rows) =>
        x.request("/payments", t.token, { machine: t.vm.id, rows });
      const ack = g.flush
        ? await g.flush(t, offset, rows.length)
        : await send(rows.slice(offset));
      assert.equal(ack.machine, t.vm.id);
      assert.equal(ack.inserted, rows.length - offset);
      assert.equal((await send([rows[0]])).inserted, 0);
      assert.equal(
        (await send([[rows[0][0], rows[0][1] + 1, rows[0][2]]])).status,
        409,
      );
      return rows;
    };
    await wait(230);
    const next = await drain(primary, initial.length);
    const sealed = expected(next);
    r.sealed = next.length;
    r.stale = await transfer(x, primary, backup, sealed);
    assert.equal(r.stale.outcome, "rejected");
    assert.equal((await c.port.get(r.port.id)).to.machine, primary.vm.id);
    await replay(backup, next.slice(initial.length));
    g.set("rollback");
    r.rollback = await transfer(x, primary, backup, sealed, { fault: true });
    assert.equal(r.rollback.outcome, "rolled-back");
    assert.equal(r.rollback.reason, "Injected post-route failure");
    log("rollback confirmed");
    const crash =
      process.env.IMMORTAL_CRASH === undefined
        ? seed % 3 === 1
        : process.env.IMMORTAL_CRASH === "yes";
    const ptr = (t) => ({ id: t.vm.id, token: t.token });
    save(work + "/job", {
      session,
      from: ptr(primary),
      to: ptr(backup),
      port: r.port.id,
      digest: sealed,
      crash,
    });
    g.set("controller");
    const matrix = process.env.IMMORTAL_MATRIX === "yes";
    const faults = matrix
      ? ["fence", "route", "network-audit", "activated"]
      : crash
        ? ["network-audit"]
        : [];
    const exits = [],
      discoveries = [];
    for (let i = 0; i < faults.length + 2; i++) {
      const worker = fork("./controller.mjs", [work, faults[i] || "none"], {
        stdio: ["ignore", "inherit", "inherit", "ipc"],
      });
      worker.on("message", (data) => {
        discoveries.push(data);
        log("discovery", data.from, data.to, data.route);
      });
      const exit = await once(worker, "exit");
      exits.push(exit);
      if (exit[1] === "SIGKILL" && i < faults.length + 1) {
        g.set("resume");
        await wait(250);
        continue;
      }
      assert.equal(exit[0], 0);
      break;
    }
    r.controller = { exits, discoveries, faults, ...read(work + "/decision") };
    unlinkSync(work + "/job");
    assert.equal(r.controller.decision.outcome, "promoted");
    if (matrix) {
      assert.equal(exits.length, 5);
      assert.equal(r.controller.decision.recoveredActive, true);
    }
    log("controller", r.controller.resume ? "resumed" : "normal");
    g.set("after");
    await rpc(vm, "forensic");
    await c.machine.hibernate(vm, { wait: true, signal });
    assert.equal((await c.machine.get(vm)).phase, "hibernated");
    await c.machine.wake(vm, { wait: true, signal });
    const archive = await rpc(vm, "inspect");
    assert.equal(archive.events.at(-1).moment, "after-wake");
    assert(archive.reply.blocked);
    assert.equal(archive.reply.original.digest, r.incident.digest);
    assert.deepEqual(archive.reply.rows, f.stored);
    r.forensics = archive;
    r.gateway = await g.finish();
    const rows = await drain(backup, next.length);
    if (g.flush) r.edgeReads = g.reads;
    r.final = await x.request("/audit", backup.token);
    assert.equal(r.final.digest, expected(rows));
    assert.equal(r.final.machine, backup.vm.id);
    assert.equal(r.final.count, BASE + r.gateway.accepted);
    r.elapsedMs = ms(t);
    log("verified", r.final.count);
  } finally {
    try {
      if (g) await g.close();
    } finally {
      try {
        r.cleaned = await x.clear();
        unlinkSync(dir + "/session");
      } finally {
        await c.close();
      }
    }
  }
  r.totalMs = ms(t);
  return r;
}
const unlock = lease(dir + "/run.lock");
try {
  await reconcile(dir);
  await withImage(dir, async (base) => {
    for (let seed = +first; seed < +first + Number(count); seed++) {
      const file = dir + "/" + seed + ".json";
      if (existsSync(file)) {
        assert.equal(read(file).cleaned, true);
        continue;
      }
      const result = await run(seed, base);
      save(file, result);
      console.log("PASS", seed, result.totalMs);
    }
  });
} finally {
  unlock();
}
