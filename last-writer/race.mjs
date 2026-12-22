import { drawPolicies, compare } from "./prospect.mjs";
// Run from the signed immortal directory, which contains the guest assets.
import { fork } from "node:child_process";
import { randomUUID, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, writeFileSync, unlinkSync } from "node:fs";
import assert from "node:assert/strict";
import { cluster, reconcile, scope, withImage } from "../immortal/infra.mjs";
import { schema, digest } from "../immortal/policy.mjs";
import { state, ms } from "../immortal/contract.mjs";
import {
  policies,
  issue,
  diagnose,
  samples,
  challenge,
  assess,
  choose,
  locked,
} from "./judge.mjs";
import { candidates } from "./plans.mjs";

const [dir, ...cases] = process.argv.slice(2);
assert(dir && cases.length && process.env.FORKLINE_LAB === "isolated");
mkdirSync(dir, { recursive: true, mode: 0o700 });
function save(name, record) {
  writeFileSync(dir + "/" + name + ".json", JSON.stringify(record), {
    flag: "wx",
    mode: 0o600,
    flush: true,
  });
}
async function infer(input) {
  // No Virtax token, DB, rows, oracle or validation set crosses the model interface.
  const worker = fork(
    new URL("./infer.mjs", import.meta.url),
    ["runs/coder.gguf"],
    {
      stdio: ["pipe", "inherit", "inherit", "ipc"],
      env: { PATH: process.env.PATH, HOME: process.env.HOME },
    },
  );
  let reply;
  worker.on("message", (r) => {
    reply = r;
  });
  const done = once(worker, "exit");
  worker.stdin.end(JSON.stringify(input));
  const [code] = await done;
  if (code !== 0 || !reply?.sets) {
    save("rejection-" + Date.now(), { input, reply, code });
    throw Error("Generation stopped");
  }
  return reply;
}
async function race(p, base) {
  const start = performance.now(),
    f = issue(p),
    session = scope(dir + "/session");
  const x = await cluster(base, session, f.code);
  const r = {
    started: new Date().toISOString(),
    session,
    policy: p,
    manifest: digest(f.manifest),
  };
  const label = p.id + "-" + session.slice(-8);
  try {
    const { vm } = await x.boot(),
      token = randomUUID();
    const seed = await x.rpc(vm, "seed", {
      machine: vm.id,
      rows: f.records,
      schema,
      token,
    });
    r.origin = { machine: vm.id, commitment: seed.reply.commitment };
    const record = (await x.rpc(vm, "diagnose", { probes: samples })).reply;
    assert.equal(state(record.records), state(f.records));
    r.damaged = diagnose(record.records, f.manifest);
    const code = {};
    for (const [i, k] of ["fee", "total"].entries()) {
      code[k] = Buffer.from(
        await x.c.machine.fs.read(vm, "/experiment/" + k + ".mjs"),
      ).toString();
      assert.equal(digest(code[k]), record.modules[i]);
    }
    r.observed = {
      terms: { unit: p.unit, mode: p.mode },
      code,
      failures: record.observed,
    };
    await x.rpc(vm, "fence");
    const point = await x.capture(vm);
    r.point = point.id;
    console.log(p.name, "Point", point.id, "damaged", r.damaged.length);
    const at = performance.now();
    r.inference = await infer(r.observed);
    r.inferenceMs = ms(at);
    let plans;
    if (p.id > 6) {
      const result = compare(r.inference.sets, record.records, f.manifest);
      plans = result.plans;
      r.learning = result.fit;
    } else plans = candidates(r.inference.sets);
    r.seal = {
      source: digest(r.observed),
      output: digest(r.inference),
      plans: locked(plans),
      time: ms(start),
    };
    save("seal-" + label, r.seal);
    console.log("LOCKED", r.seal.plans, r.inferenceMs);
    const nonce = randomBytes(32).toString("hex");
    const probes = challenge(p, nonce);
    r.draw = { nonce, input: digest(probes), time: ms(start) };
    const begin = performance.now();
    const trials = await Promise.allSettled(
      plans.map(async (plan, slot) => {
        const { vm: branch, network, disk } = await x.open(point);
        const readyMs = ms(begin);
        const { events, reply } = await x.rpc(branch, "trial", {
          ...plan,
          machine: branch.id,
          probes,
          ids: r.damaged,
        });
        const row = {
          slot,
          name: plan.name,
          disk,
          network,
          ...reply,
          events,
          readyMs,
          endMs: ms(begin),
        };
        assert.equal(reply.machine, branch.id);
        assert.equal(reply.before.digest, state(f.records));
        assert.equal(digest(reply.memory), r.origin.commitment);
        assert.deepEqual(
          reply.modules,
          ["fee", "total"].map((k) => digest((plan.code || f.code)[k])),
        );
        assert.deepEqual(
          events.map((e) => e.moment),
          ["before-capture", "after-start-from-point"],
        );
        row.reasons = assess(row, p, probes);
        console.log(p.id, slot, plan.name, row.reasons.join(",") || "eligible");
        return row;
      }),
    );
    r.forkMs = ms(begin);
    r.trials = trials.map((t) => {
      if (t.status === "rejected") throw t.reason;
      return t.value;
    });
    r.winner = choose(r.trials);
    r.durationMs = ms(start);
  } finally {
    try {
      r.cleaned = await x.clear();
      unlinkSync(dir + "/session");
    } finally {
      await x.c.close();
    }
  }
  r.totalMs = ms(start);
  save("race-" + label, r);
  console.log("COMPLETE", p.id, r.winner, r.totalMs);
}
await reconcile(dir);
await withImage(dir, async (base) => {
  if (cases.length === 1 && cases[0] === "prospective") {
    const draw = drawPolicies();
    save("policies", draw);
    console.log("Draw", JSON.stringify(draw));
    for (const p of draw) await race(p, base);
    return;
  }
  for (const id of cases) {
    const p = policies[+id - 1];
    assert(p);
    await race(p, base);
  }
});
