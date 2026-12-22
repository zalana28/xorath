import test from "node:test";
import assert from "node:assert/strict";
import { checkModel, checkIncident, json, signature } from "./audit.mjs";
import { distribution } from "./verify.mjs";
const original = json("evidence/a/1.json");
const proposals = await checkModel("evidence/a/model");
test("verifies the signed file set and refuses key substitution", () => {
  signature();
  assert.throws(() => signature("substitution"));
  const s = json("evidence/signature.json");
  s.files["guest.mjs"] = "altered";
  assert.throws(() => signature(undefined, s));
});
test("checks the complete first incident independently", () =>
  checkIncident(original, proposals));
for (const [name, mutate] of Object.entries({
  "reused VM": (r) => (r.trials[2].machine = r.source.machine),
  "shared network": (r) => (r.trials[3].network = r.trials[0].network),
  "replaced module": (r) => (r.trials[4].modules[0] = "not the model"),
  "stale Point": (r) => (r.trials[3].before.digest = r.final.digest),
  "falsified integrity": (r) => (r.trials[4].after.integrity = "damaged"),
  "lost journal row": (r) => r.staged[0].inserted--,
  "misreported canary": (r) => (r.trials[3].failed = 0),
  "unfenced primary": (r) => (r.fence = 200),
  "wrong HTTP responder": (r) =>
    (r.routes[1].confirm.machine = r.source.machine),
  "missing replay ID": (r) => (r.final.digest = r.catchup.audit.digest),
  "duplicate accepted twice": (r) => (r.second.duplicate.inserted = 1),
  "writable forensic service": (r) => (r.forensics.reply.blocked = false),
  "wrong wake hook": (r) => r.forensics.events.pop(),
  "missing cleanup": (r) => (r.cleaned = false),
}))
  test("detects " + name, () => {
    const r = structuredClone(original);
    mutate(r);
    assert.throws(() => checkIncident(r, proposals));
  });
test("nearest-rank latency summaries do not change input order", () => {
  const a = [7, 1, 9, 3];
  assert.deepEqual(distribution(a), {
    n: 4,
    min: 1,
    p50: 3,
    p95: 9,
    p99: 9,
    max: 9,
  });
  assert.equal(a[0], 7);
});
test("stale route was fenced and service returned to current replica", async () => {
  const { checkRollback } = await import("./audit.mjs");
  const r = json("evidence/stale.json");
  checkRollback(r);
  r.handoff.events[3].name = "active";
  assert.throws(() => checkRollback(r));
});
