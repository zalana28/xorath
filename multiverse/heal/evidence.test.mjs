import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { open, check } from "./evidence.mjs";
const read = (f) =>
  readFileSync(new URL("evidence/" + f, import.meta.url), "utf8");
const raw = read("report.json"),
  pem = read("issuer.pem");
const report = open(raw, pem);
test("signed receipts for two separate Points", () => {
  assert.equal(report.notes.trials.length + report.inbox.trials.length, 7);
});
test("modified payload and issuer substitution", () => {
  assert.throws(
    () => open(raw.replace("xorath/service-report", "changed"), pem),
    /Untrusted/,
  );
  const key = generateKeyPairSync("ed25519").publicKey.export({
    type: "spki",
    format: "pem",
  });
  assert.throws(() => open(raw, key), /Untrusted/);
});
for (const [name, mutate] of Object.entries({
  "application swap": (r) =>
    (r.notes.applied.machine = r.notes.trials[2].machine),
  "missing repeat": (r) => r.inbox.trials.pop(),
  "invalid disk": (r) =>
    (r.notes.host.machines[2].copy = r.notes.host.machines[1].copy),
  "recovery state": (r) => (r.notes.applied.initial = "unknown"),
  "lost event": (r) => (r.inbox.applied.data.count = 2),
  "source change": (r) => (r.notes.sources["worker.mjs"] = "changed"),
  "missing rollback": (r) => (r.notes.trials[1].events = []),
  "invalid release": (r) => (r.nginx.results[1].release = "broken"),
})) {
  test("reject " + name, () => {
    const data = structuredClone(report);
    mutate(data);
    assert.throws(() => check(data));
  });
}
