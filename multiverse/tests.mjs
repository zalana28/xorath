import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, open, plan } from "./proof.mjs";
import {
  orders,
  train,
  execute,
  inspect,
  rank,
  oracle,
  faults,
  hash,
} from "./models.mjs";
import { change } from "./counterfactual.mjs";
const raw = readFileSync("evidence/proof.json", "utf8");
const key = readFileSync("evidence/issuer.pem");
const p = open(raw, key);
test("independent resource counts and lifecycle bindings", () => {
  assert.equal(p.total, 100);
  assert.equal(p.host.machines.length, 102);
  assert.equal(
    p.host.hooks.filter((h) => h.hook === "after-start-from-point").length,
    101,
  );
  assert.equal(new Set(p.results.map((r) => r.nonce)).size, 1);
  assert.equal(new Set(p.results.map((r) => r.machine)).size, 100);
  assert.equal(p.active.length, 0);
});
test("every agent faces every scenario once", () => {
  for (let i = 0; i < 5; i++) {
    const runs = p.results.filter((r) => r.agent === i);
    assert.equal(new Set(runs.map((r) => r.scenario)).size, 20);
    assert.equal(new Set(runs.map((r) => r.fault)).size, faults.length);
  }
  assert.equal(plan(99).scenario, 19);
});
test("reproduce all 100 traces using generated policies", async () => {
  const policies = await Promise.all(
    train().map(
      (code) => import("data:text/javascript," + encodeURIComponent(code)),
    ),
  );
  for (const r of p.results) {
    const prefix = oracle(r.scenario).slice(0, p.checkpoint);
    const tail = execute(
      orders(r.scenario),
      p.checkpoint,
      prefix.at(-1)[0],
      policies[r.agent].accept,
    );
    assert.deepEqual(prefix.concat(tail), r.trace);
  }
});
test("failure and selected repair", () => {
  const faulty = p.results.find((r) => r.id === 1);
  assert.equal(inspect(faulty.trace, 0).first, 777);
  assert.equal(rank(p.results)[0].i, p.champion);
  assert.deepEqual(p.recovery.trace, oracle(0));
  assert.equal(
    hash(readFileSync("evidence/repair.mjs", "utf8")),
    p.recovery.code,
  );
});
test("alternate order and rewind guard", async () => {
  const r = await change(p, "evidence", 1, 777, 1);
  assert.deepEqual(r.observed, [1, false]);
  assert.deepEqual(r.alternative, [0, true]);
  assert.deepEqual((await change(p, "evidence", 1, 777, 2)).alternative, [
    1,
    false,
  ]);
  await assert.rejects(change(p, "evidence", 1, p.checkpoint, 1));
  await assert.rejects(change(p, "evidence", 1, 777, -1));
});
test("modified repair cannot execute", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mv-"));
  try {
    writeFileSync(join(dir, "repair.mjs"), 'throw Error("unsafe")');
    await assert.rejects(change(p, dir, 1, 777, 1), /digest/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test("wrong issuer and tampering", () => {
  const pub = generateKeyPairSync("ed25519").publicKey.export({
    type: "spki",
    format: "pem",
  });
  assert.throws(() => open(raw, pub), /Signature/);
  assert.throws(
    () => open(raw.replace("xorath/5", "xorath/6"), key),
    /Signature/,
  );
});
for (const [name, edit] of Object.entries({
  disk: (d) => (d.host.machines[1].copy = d.host.machines[2].copy),
  hook: (d) => d.host.hooks.pop(),
  marker: (d) => (d.results[1].nonce = "bad"),
  source: (d) => (d.sources["live.mjs"] = "bad"),
  fault: (d) => (d.results[0].evidence = "wrong"),
  winner: (d) => (d.champion = 0),
  trace: (d) => d.results[4].trace[799][0]++,
  score: (d) => d.results[0].mismatch++,
  cost: (d) => d.results[3].cost++,
  incomplete: (d) => d.results.pop(),
})) {
  test("reject invalid " + name, () => {
    const d = structuredClone(p);
    edit(d);
    assert.throws(() => check(d));
  });
}
