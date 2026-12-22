import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { json, model, check, signature, drills, stress } from "./audit.mjs";
export function stats(values) {
  const a = [...values].sort((x, y) => x - y);
  assert(a.length && a.every(Number.isFinite));
  const q = (p) => a[Math.ceil(a.length * p) - 1];
  return {
    n: a.length,
    min: a[0],
    p50: q(0.5),
    p95: q(0.95),
    p99: q(0.99),
    max: a.at(-1),
  };
}
export function load() {
  signature();
  drills();
  for (const test of ["fresh", "outside"]) stress(test);
  const runs = [];
  for (const [name, start] of [
    ["a", 1],
    ["b", 11],
    ["c", 21],
  ]) {
    const path = "evidence/" + name;
    const plans = model(path + "/model");
    const inventory = readFileSync(path + "/inventory.log", "utf8");
    for (const kind of [
      "machines",
      "points",
      "networks",
      "disks",
      "public ports",
    ])
      assert(inventory.includes("No " + kind + "."));
    const log = readFileSync(path + "/series.log", "utf8");
    for (let i = start; i < start + 10; i++) {
      const r = check(json(path + "/" + i + ".json"), plans);
      assert.equal(r.seed, i);
      assert.equal(r.controller.resume, i % 3 === 1);
      assert(
        log.includes("PASS " + i + " " + r.totalMs) &&
          log.includes("Inventory empty " + r.session),
      );
      runs.push({ ...r, lab: name });
    }
  }
  for (const field of ["point", "session"])
    assert.equal(new Set(runs.map((r) => r[field])).size, runs.length);
  assert.equal(new Set(runs.map((r) => r.profile)).size, 6);
  return runs;
}
export function summarize(runs) {
  const samples = runs.flatMap((r) => r.gateway.samples);
  const handoffs = runs.flatMap((r) => [r.promotion, r.controller.decision]);
  const all = runs.flatMap((r) => [...r.trials, r.replica]);
  const sum = (fn) => runs.reduce((s, r) => s + fn(r), 0);
  const winners = {};
  for (const r of runs) winners[r.winner] = (winners[r.winner] || 0) + 1;
  return {
    incidents: runs.length,
    restores: all.length,
    rows: sum((r) => r.final.count),
    damaged: sum((r) => r.diagnosis.ids.length),
    writes: sum((r) => r.replica.changes.reduce((a, b) => a + b, 0)),
    accepted: samples.length,
    trialsAccepted: samples.filter((s) => s[0] === "trials").length,
    resumed: sum((r) => Number(r.controller.resume)),
    winners,
    rejections: sum((r) => r.trials.filter((t) => t.reasons.length).length),
    latencyMs: stats(samples.map((s) => s[2])),
    ackGapMs: stats(
      runs.flatMap((r) =>
        r.gateway.samples
          .slice(1)
          .map((s, i) => Number((s[1] - r.gateway.samples[i][1]).toFixed(2))),
      ),
    ),
    activationMs: stats(handoffs.map((t) => t.route.activationMs)),
    transferMs: stats(handoffs.map((t) => t.elapsedMs)),
    staleMs: stats(runs.map((r) => r.stale.elapsedMs)),
    rollbackMs: stats(runs.map((r) => r.rollback.elapsedMs)),
    recoveryMs: stats(runs.map((r) => r.recoveryMs)),
    totalMs: stats(runs.map((r) => r.totalMs)),
    trialMs: stats(
      all.map((t) => Number((t.finishedMs - t.startMs).toFixed(2))),
    ),
    peakSampleRSS: Math.max(...all.map((t) => t.metrics.rss)),
    overlapMs: stats(
      runs.map((r) =>
        Number(
          (
            Math.min(...r.trials.map((t) => t.finishedMs)) -
            Math.max(...r.trials.map((t) => t.runningMs))
          ).toFixed(2),
        ),
      ),
    ),
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(summarize(load()), null, 2));
