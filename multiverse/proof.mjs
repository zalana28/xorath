import assert from "node:assert/strict";
import { createPublicKey, verify, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { inspect, hash, rank, train, oracle, faults } from "./models.mjs";
export const sources = () =>
  Object.fromEntries(
    ["worker.mjs", "models.mjs", "chaos.mjs", "live.mjs", "run.mjs"].map(
      (f) => [f, hash(readFileSync(new URL(f, import.meta.url), "utf8"))],
    ),
  );
export const cost = (wall) => (wall * (47000 + 14000)) / 3600000;
export function plan(i) {
  const scenario = Math.floor(i / 5);
  return {
    id: i + 1,
    agent: (i + scenario) % 5,
    scenario,
    fault: faults[scenario % 7],
  };
}
export function check(p) {
  const { host, results, checkpoint, total, champion, recovery } = p;
  assert.equal(p.format, "xorath/5");
  assert(
    Number.isInteger(total) &&
      total >= 5 &&
      total <= 100 &&
      total % 5 === 0 &&
      results.length === total,
  );
  assert(Number.isInteger(checkpoint) && checkpoint > 0 && checkpoint < 777);
  assert.equal(p.trigger, 777);
  assert.deepEqual(p.sources, sources());
  assert(
    host.point &&
      host.source &&
      host.session &&
      /@sha256:[a-f0-9]{64}$/.test(host.image),
  );
  assert.equal(host.paused.prefix, hash(oracle(0).slice(0, checkpoint)));
  assert.equal(host.machines.length, total + 2);
  assert.equal(host.machines[0].machine, host.source);
  for (const k of ["machine", "network", "copy"]) {
    const ids = host.machines.slice(k === "copy" ? 1 : 0).map((m) => m[k]);
    assert(
      ids.every(Boolean) && new Set(ids).size === ids.length,
      "Resource reuse",
    );
  }
  const [init, cut, ...hooks] = host.hooks;
  assert.equal(init.machine, host.source);
  assert.equal(init.hook, "init");
  assert.equal(cut.machine, host.source);
  assert.equal(cut.hook, "before-capture");
  assert.equal(cut.stage, "P0");
  assert.equal(hooks.length, total + 1);
  const machines = new Set(host.machines.slice(1).map((m) => m.machine));
  const programs = train();
  const seen = new Set();
  const evidence = [
    "clean",
    "touched 33554432",
    "file size limit",
    "ECONNREFUSED",
    "closed sqlite connection",
    "SIGKILL",
    "replica rejected",
  ];
  for (const r of [...results, recovery]) {
    const item =
      r === recovery
        ? { id: total + 1, agent: champion, scenario: 0, fault: "Control" }
        : plan(r.id - 1);
    assert(
      Number.isInteger(r.id) &&
        r.id > 0 &&
        r.id <= total + 1 &&
        !seen.has(r.id),
    );
    seen.add(r.id);
    for (const k of Object.keys(item)) assert.equal(r[k], item[k]);
    assert.equal(r.evidence, evidence[faults.indexOf(r.fault)]);
    assert(
      machines.delete(r.machine) &&
        hooks.some(
          (h) =>
            h.machine === r.machine &&
            h.hook === "after-start-from-point" &&
            h.stage === "P0",
        ),
      "Missing restore",
    );
    assert.equal(hash(r.nonce), host.paused.commitment);
    assert.equal(r.code, hash(programs[r.agent]));
    assert.equal(hash(r.trace.slice(0, checkpoint)), host.paused.prefix);
    for (const [k, v] of Object.entries(inspect(r.trace, r.scenario)))
      assert.equal(r[k], v);
    for (const k of ["ms", "cpu", "rss", "wall"])
      assert(Number.isFinite(r[k]) && r[k] > 0);
    assert.equal(r.cost, cost(r.wall));
  }
  const best = rank(results)[0];
  assert.equal(best.misses, 0);
  assert.equal(champion, best.i);
  const broken = results.find((r) => r.scenario === 0 && r.agent === 0);
  assert.equal(broken.first, p.trigger);
  assert.equal(recovery.mismatch, 0);
  assert.equal(
    recovery.digest,
    results.find((r) => r.scenario === 0 && r.agent === champion).digest,
  );
  return p;
}
export function seal(p, key) {
  const payload = JSON.stringify(check(p));
  return JSON.stringify({
    payload,
    signature: sign(null, Buffer.from(payload), key).toString("hex"),
  });
}
export function open(text, pem) {
  const { payload, signature } = JSON.parse(text),
    key = createPublicKey(pem);
  assert(
    key.asymmetricKeyType === "ed25519" &&
      typeof payload === "string" &&
      typeof signature === "string" &&
      /^[a-f0-9]{128}$/.test(signature) &&
      verify(null, Buffer.from(payload), key, Buffer.from(signature, "hex")),
    "Signature rejected",
  );
  return check(JSON.parse(payload));
}
