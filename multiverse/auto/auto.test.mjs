import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { hash, inspect, patch, failures } from "./guard.mjs";
import { audit, attest, checkTraffic, checkVM, logs } from "./audit.mjs";
const read = (file) => readFileSync(file, "utf8");
const invoice = read("evidence/validated-bill/repair.mjs");
const shipping = read("evidence/validated-ship/repair.mjs");
const traffic = () => ["drill", "extra", "resilience"].flatMap(logs);
test("verify signed artifacts and all lab observations", async () => {
  attest(read("evidence/issuer.pem"));
  await audit();
});
test("reject alternate signing key", () => {
  const key = generateKeyPairSync("ed25519").publicKey.export({
    format: "pem",
    type: "spki",
  });
  assert.throws(() => attest(key));
});
test("all cent values 0..1000 across 0..100% vs integer arithmetic", async () => {
  for (let percent = 0; percent <= 100; percent++) {
    const cases = Array.from({ length: 1001 }, (_, cents) => [
      [cents, percent],
      Math.floor((cents * (100 - percent) + 50) / 100),
    ]);
    assert.deepEqual(await failures(invoice, cases), []);
  }
});
test("shipping 0..5000 grams vs integer arithmetic", async () => {
  for (const rate of [0, 1, 77, 500, 9999]) {
    assert.deepEqual(
      await failures(
        shipping,
        Array.from({ length: 5001 }, (_, grams) => [
          [grams, rate],
          Math.floor((grams + 999) / 1000) * rate,
        ]),
      ),
      [],
    );
  }
});
test("no import, extra declarations, loops or effects in returned expression", () => {
  for (const code of [
    'import "x";',
    "export function f(){while(true){}}",
    "export function f(x){return x} export const y=2",
  ])
    assert.throws(() => inspect(code));
  for (const expr of [
    "process.env",
    "globalThis",
    "Math.random()",
    'Math["round"](cents)',
    "cents++",
    "(cents=1)",
    "(()=>1)()",
    'import("node:fs")',
    'Math.constructor("return 0")()',
  ])
    assert.throws(() => patch(invoice, "return " + expr + ";"));
});
test("healthy project has no repair trigger", async () => {
  assert.deepEqual(
    await failures(invoice, JSON.parse(read("invoice/contract.json")).examples),
    [],
  );
});
for (const [name, edit] of Object.entries({
  "duplicate VM": (p) => (p.trials[2].machine = p.trials[1].machine),
  "wrong state": (p) => (p.applied.initial = "different"),
  "unapproved code": (p) => (p.sources["repair.mjs"] = "changed"),
  "failed repeat": (p) => (p.trials[2].accepted = false),
  "missing hook": (p) => p.host.hooks.pop(),
})) {
  test("reject " + name, () => {
    const p = JSON.parse(read("evidence/bill.json"));
    edit(p);
    assert.throws(() => checkVM(p, invoice, 13));
  });
}
for (const [name, edit] of Object.entries({
  "stale recovery": (rows) => rows.at(-1).replicas[1].count--,
  "ledger mismatch": (rows) => (rows.at(-1).replicas[1].digest = "changed"),
  "false acknowledgment": (rows) =>
    (rows.find((r) => r.status === 503).status = 200),
  "bad price": (rows) => rows.find((r) => r.row).row.result++,
  "wrong release": (rows) => (rows[0].replicas[0].source = "changed"),
})) {
  test("reject " + name, () => {
    const rows = traffic();
    edit(rows);
    assert.throws(() => checkTraffic(rows, hash(invoice)));
  });
}
