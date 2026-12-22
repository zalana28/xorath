import test from "node:test";
import assert from "node:assert/strict";
import { json, model, signature, check } from "./audit.mjs";
import { stats } from "./verify.mjs";
const original = json("evidence/a/1.json"),
  plans = model("evidence/a/model");
test("signed source, tests, logs, docs and receipts", () => {
  signature();
  const s = json("evidence/signature.json");
  for (const f of [
    "README.md",
    "REPORT.md",
    "LAB.md",
    "boxd-tests.txt",
    "guest.mjs",
    "evidence/c/30.json",
    "recorder/Dockerfile",
  ])
    assert(s.files[f]);
  assert.throws(() => signature("untrusted"));
  s.files["README.md"] = "changed";
  assert.throws(() => signature(undefined, s));
});
test("independently recompute a complete incident", () =>
  check(original, plans));
test("nearest rank percentiles", () =>
  assert.equal(stats([3, 7, 1, 6]).p50, 3));
for (const [name, mutation] of Object.entries({
  "duplicate machine": (r) => (r.trials[0].machine = r.source.machine),
  "shared disk": (r) => (r.trials[1].disk = r.replica.disk),
  "shared network": (r) => (r.trials[1].network = r.replica.network),
  "lost memory lineage": (r) => (r.replica.memory = "0"),
  "unflushed WAL": (r) => (r.replica.events[0].wal.busy = 1),
  "altered module": (r) => (r.trials[0].modules[0] = "other"),
  "omitted damaged id": (r) => r.diagnosis.ids.pop(),
  "unbounded changes": (r) => (r.replica.changes[0] = 170000),
  "altered canary": (r) => r.replica.observed[0][4]++,
  "missing telemetry": (r) => (r.replica.metrics.fd = 0),
  "wrong winner": (r) => (r.winner = "Restart"),
  "hidden rejection": (r) => (r.trials[0].reasons = []),
  "stale standby routed": (r) => (r.stale.route = r.promotion.route),
  "missing preflight": (r) => r.promotion.events.shift(),
  "rollback failure": (r) => (r.rollback.outcome = "promoted"),
  "unfenced write": (r) => (r.rollback.route.blocked = 200),
  "unexpected controller exit": (r) => (r.controller.exits[0] = [1, null]),
  "no lease": (r) => (r.controller.secondWriterBlocked = false),
  "missing checkpoint": (r) => (r.controller.interrupted = null),
  "lost acknowledged payment": (r) => r.gateway.samples.pop(),
  "duplicate accepted": (r) => (r.gateway.duplicate[1] = 1),
  "endpoint outage": (r) => (r.gateway.samples[10][3] = 500),
  "incomplete ledger": (r) => r.final.count--,
  "changed historical charge": (r) => (r.final.digest = "bad"),
  "writable archive": (r) => (r.forensics.reply.blocked = false),
  "modified evidence": (r) => r.forensics.reply.rows[0][3]++,
  "incomplete cleanup": (r) => (r.cleaned = false),
})) {
  test("refuse " + name, () => {
    const r = structuredClone(original);
    mutation(r);
    assert.throws(() => check(r, plans));
  });
}
test("orphan reconciliation, refuse-all queue and live browser receipts", async () => {
  const { drills } = await import("./audit.mjs");
  assert(drills().pending > 0);
});
