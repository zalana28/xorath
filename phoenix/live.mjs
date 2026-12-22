import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync, readFileSync, mkdirSync, renameSync } from "node:fs";
import { cluster, withImage } from "./infra.mjs";
import { schema, digest } from "./policy.mjs";
import { BASE, MORE, input, oracle } from "./data.mjs";
import { ms, traffic, journal } from "./journal.mjs";
import { plans, explain } from "./plans.mjs";
const [folder, out, howMany = "1", start = "1"] = process.argv.slice(2);
import { execFile } from "node:child_process";
import { promisify } from "node:util";
let strategies;

assert(
  out &&
    Number.isSafeInteger(+howMany) &&
    +howMany > 0 &&
    +howMany <= 20 &&
    Number.isSafeInteger(+start) &&
    +start > 0,
);
mkdirSync(out);
async function incident(seed, base) {
  const x = await cluster(base),
    { c, signal, rpc } = x;
  const clock = performance.now();
  const file = out + "/" + seed + ".sqlite";
  const result = {
    seed,
    session: x.session,
    started: new Date().toISOString(),
    image: process.env.VIRTAX_IMAGE,
    routes: [],
  };
  const originalToken = randomUUID();
  const log = (...s) => console.error(seed, ms(clock), ...s);
  try {
    const { vm } = await x.boot();
    const init = await rpc(vm, "seed", {
      machine: vm.id,
      seed,
      token: originalToken,
      schema,
    });
    result.source = { machine: vm.id, commitment: init.reply.commitment };
    result.route = await x.route(vm);
    await x.ready(vm, originalToken);
    result.incident = await x.request("/audit", originalToken);
    const incidentAt = performance.now();
    assert(
      result.incident.status === 200 &&
        result.incident.machine === vm.id &&
        result.incident.wrong === 1000 &&
        result.incident.count === BASE &&
        result.incident.integrity === "ok",
    );
    await rpc(vm, "fence");
    const p = await x.capture(vm);
    result.point = p.id;
    result.captureMs = ms(incidentAt);
    log("Captured", p.id);
    if (!strategies) {
      if (folder.endsWith(".gguf")) {
        const runAt = performance.now();
        await promisify(execFile)(
          process.execPath,
          ["generate.mjs", folder, out + "/model"],
          { timeout: 200000 },
        );
        result.inferenceMs = ms(runAt);
      }
      strategies = await plans(
        folder.endsWith(".gguf") ? out + "/model" : folder,
      );
    }
    result.proposal = digest(strategies);
    const expected = oracle(seed, BASE);
    const groupStart = performance.now();
    async function trial(strategy) {
      const startMs = ms(groupStart);
      const { vm: branch, network, disk } = await x.open(p);
      const runningMs = ms(groupStart);
      const { events, reply } = await rpc(branch, "trial", {
        ...strategy,
        machine: branch.id,
      });
      assert.deepEqual(
        events.map((h) => h.moment),
        ["before-capture", "after-start-from-point"],
      );
      assert.equal(digest(reply.memory), result.source.commitment);
      assert.equal(reply.before.digest, result.incident.digest);
      assert.equal(reply.machine, branch.id);
      assert.deepEqual(
        reply.modules,
        ["fee", "total"].map((f) =>
          digest(
            strategy.code
              ? strategy.code[f]
              : readFileSync("broken/" + f + ".mjs", "utf8"),
          ),
        ),
      );
      const reasons = explain(reply, expected);
      if (reasons.length) await c.machine.pause(branch, { wait: true, signal });

      log(strategy.name, branch.id, reply.after.wrong, reply.failed);
      return {
        branch,
        report: {
          name: strategy.name,
          startMs,
          runningMs,
          finishedMs: ms(groupStart),
          events,
          network,
          disk,
          ...reply,
          reasons,
        },
      };
    }
    const settled = await Promise.allSettled([
      ...strategies.slice(0, 5).map(trial),
      traffic(file, seed),
    ]);
    for (const s of settled) if (s.status === "rejected") throw s.reason;
    const { rows, receipt } = settled.pop().value;
    result.journal = receipt;
    const trials = settled.map((s) => s.value);
    assert.equal(
      trials.filter((t) => !t.report.reasons.length).length,
      1,
      "No unique safe strategy",
    );
    const approved = strategies.find(
      (s) =>
        s.name === trials.find((t) => !t.report.reasons.length).report.name,
    );
    trials.push(await trial({ ...approved, name: "repeat" }));
    result.trials = trials.map((t) => t.report);
    const winners = trials.filter((t) => !t.report.reasons.length);
    assert.deepEqual(
      winners.map((t) => t.report.name),
      ["joint", "repeat"],
    );
    const sum = BASE + MORE;
    const full = oracle(seed, sum);
    const [primary, standby] = winners.map((t) => ({
      vm: t.branch,
      token: randomUUID(),
    }));
    async function sync(target, items, expectedHash) {
      let inserted = 0;
      for (let i = 0; i < items.length; i += 500) {
        inserted += (
          await rpc(target.vm, "replay", { rows: items.slice(i, i + 500) })
        ).reply.inserted;
      }
      const a = (await rpc(target.vm, "audit")).reply;
      assert.equal(a.digest, expectedHash);
      assert(!a.wrong && a.integrity === "ok");
      return { machine: target.vm.id, inserted, audit: a };
    }
    const staged = await Promise.allSettled(
      [primary, standby].map(async (target) => {
        await rpc(target.vm, "stage", {
          token: target.token,
          digest: expected,
        });
        return sync(target, rows, full);
      }),
    );
    for (const s of staged) if (s.status === "rejected") throw s.reason;
    result.staged = staged.map((s) => s.value);
    log("Replayed", receipt.accepted);
    async function promote(target, expectedHash) {
      const t = performance.now();
      const route = await x.route(target.vm);
      const health = await x.ready(target.vm, target.token);
      assert(health.mode === "staged" && health.status === 200);
      const blocked = await x.request("/payments", target.token, {
        machine: target.vm.id,
        rows: [rows[0]],
      });
      assert.equal(blocked.status, 409);
      const check = await x.request("/audit", target.token);
      assert.equal(check.digest, expectedHash);
      assert.equal(check.machine, target.vm.id);
      await rpc(target.vm, "activate", { digest: expectedHash });
      const confirm = await x.ready(target.vm, target.token);
      assert.equal(confirm.mode, "active");
      result.routes.push({
        ...route,
        health,
        blocked: blocked.status,
        confirm,
        ms: ms(t),
        digest: check.digest,
      });
    }
    await promote(primary, full);
    result.recoveryMs = ms(incidentAt);
    log("Promoted", primary.vm.id);
    const durable = journal(file);
    try {
      async function liveWrite(target, id) {
        const row = input(id, seed);
        assert.equal(durable.accept([row]), 1);
        const send = (r) =>
          x.request("/payments", target.token, {
            machine: target.vm.id,
            rows: [r],
          });
        const first = await send(row),
          duplicate = await send(row),
          conflict = await send([id, row[1] + 1, row[2]]);
        assert.deepEqual(
          [
            first.status,
            first.inserted,
            duplicate.status,
            duplicate.inserted,
            conflict.status,
          ],
          [200, 1, 200, 0, 409],
        );
        assert.equal(first.machine, target.vm.id);
        return { id, first, duplicate, conflict: conflict.status };
      }
      result.first = await liveWrite(primary, sum + 1);
      const fence = async (target) => {
        const state = await rpc(target.vm, "demote");
        assert.equal(state.reply.mode, "staged");
        const r = await x.request("/payments", target.token, {
          machine: target.vm.id,
          rows: [rows[0]],
        });
        assert.equal(r.status, 409);
        return r.status;
      };
      result.fence = await fence(primary);
      const next = oracle(seed, sum + 1);
      result.catchup = await sync(standby, durable.rows().slice(MORE), next);
      await promote(standby, next);
      result.second = await liveWrite(standby, sum + 2);
      result.rollbackFence = await fence(standby);
      const finalHash = oracle(seed, sum + 2);
      result.restored = await sync(
        primary,
        durable.rows().slice(MORE + 1),
        finalHash,
      );
      await promote(primary, finalHash);
      result.final = await x.request("/audit", primary.token);
      assert.equal(result.final.digest, finalHash);
      assert.equal(result.final.count, sum + 2);
      assert.equal(result.final.machine, primary.vm.id);
    } finally {
      durable.close();
    }
    log("Failback verified");
    const archived = await rpc(vm, "forensic");
    assert.equal(archived.reply.original.digest, result.incident.digest);
    await c.machine.hibernate(vm, { wait: true, signal });
    assert.equal((await c.machine.get(vm)).phase, "hibernated");
    log("Hibernated", vm.id);
    await c.machine.wake(vm, { wait: true, signal });
    const inspected = await rpc(vm, "inspect");
    assert.equal(inspected.events.at(-1).moment, "after-wake");
    assert.equal(inspected.reply.original.digest, result.incident.digest);
    assert.equal(digest(inspected.reply.memory), result.source.commitment);
    assert(inspected.reply.blocked);
    result.forensics = { hibernated: true, ...inspected };
    result.elapsedMs = ms(clock);
    log("Read-only original confirmed");
  } finally {
    try {
      result.cleaned = await x.clear();
    } finally {
      await c.close();
    }
  }
  result.totalMs = ms(clock);
  return result;
}
await withImage(async (base) => {
  for (let i = +start; i < Number(start) + Number(howMany); i++) {
    const r = await incident(i, base);
    writeFileSync(out + "/pending", JSON.stringify(r));
    renameSync(out + "/pending", out + "/" + i + ".json");
    console.log("PASS", i, r.totalMs);
  }
});
