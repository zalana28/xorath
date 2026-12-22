import {
  globSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
} from "node:fs";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { learn } from "./learn.mjs";
import { redraw } from "./redraw.mjs";
import {
  issue,
  challenge,
  assess,
  diagnose,
  samples,
  locked,
} from "./judge.mjs";
import { schema, digest } from "../immortal/policy.mjs";
import { cluster, withImage, reconcile, scope } from "../immortal/infra.mjs";
import { ms, state } from "../immortal/contract.mjs";
import { transfer } from "../immortal/cutover.mjs";
const [dir, src] = process.argv.slice(2);
assert(dir && src && process.env.FORKLINE_LAB === "isolated");
mkdirSync(dir, { recursive: true, mode: 0o700 });
function record(name, value) {
  writeFileSync(dir + "/" + name + ".json", JSON.stringify(value), {
    flag: "wx",
    mode: 0o600,
    flush: true,
  });
}
async function run(base, prior) {
  const start = performance.now();
  const p = prior.policy,
    f = issue(p),
    session = scope(dir + "/session");
  const x = await cluster(base, session, f.code);
  const r = {
    session,
    source: prior.session,
    policy: p,
    started: new Date().toISOString(),
  };
  try {
    const { vm } = await x.boot();
    const seed = await x.rpc(vm, "seed", {
      machine: vm.id,
      rows: f.records,
      schema,
      token: randomUUID(),
    });
    r.origin = { machine: vm.id, commitment: seed.reply.commitment };
    const live = (await x.rpc(vm, "diagnose", { probes: samples })).reply;
    const ids = diagnose(live.records, f.manifest);
    assert.deepEqual(ids, prior.damaged);
    assert.equal(state(live.records), state(f.records));
    await x.rpc(vm, "fence");
    const point = await x.capture(vm);
    r.point = point.id;
    r.learning = learn(prior.inference.sets, live.records, f.manifest);
    const { plan } = r.learning;
    r.seal = {
      session,
      fit: digest(r.learning),
      output: locked([plan]),
      time: ms(start),
    };
    record("commit-" + p.id, r.seal);
    console.log("LEARNED", p.id, r.seal.output);
    const nonce = randomBytes(32).toString("hex");
    const probes = redraw(nonce, [
      ...challenge(p, prior.draw.nonce),
      ...live.records,
      ...samples,
    ]);
    r.draw = { nonce, input: digest(probes), time: ms(start) };
    const { vm: branch, network, disk } = await x.open(point);
    const { events, reply } = await x.rpc(branch, "trial", {
      ...plan,
      machine: branch.id,
      ids,
      probes,
    });
    r.trial = { disk, network, events, ...reply };
    assert.equal(digest(reply.memory), r.origin.commitment);
    assert.equal(reply.before.digest, state(f.records));
    assert.equal(reply.machine, branch.id);
    r.reasons = assess(reply, p, probes);
    if (!r.reasons.length) {
      const target = { vm: branch, token: randomUUID() };
      await x.rpc(branch, "stage", {
        token: target.token,
        digest: reply.after.digest,
      });
      r.promotion = await transfer(x, null, target, reply.after.digest);
      r.audit = await x.request("/audit", target.token);
      assert.equal(r.audit.digest, reply.after.digest);
      assert.equal(r.audit.mode, "active");
    }
    console.log(
      "VERIFY",
      p.id,
      branch.id,
      r.reasons.length ? "refused" : "active",
    );
  } finally {
    try {
      r.cleaned = await x.clear();
      unlinkSync(dir + "/session");
    } finally {
      await x.c.close();
    }
  }
  r.totalMs = ms(start);
  record("learned-" + p.id, r);
  console.log("DONE", p.id, r.totalMs);
}
await reconcile(dir);
const trials = globSync(src + "/race-*.json").sort();
assert(trials.length);
await withImage(dir, async (base) => {
  for (const file of trials) await run(base, JSON.parse(readFileSync(file)));
});
