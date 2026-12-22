import {
  checkRollback,
  signature,
  checkModel,
  checkIncident,
  json,
} from "./audit.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
export function distribution(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const percentile = (q) => sorted[Math.ceil(sorted.length * q) - 1];
  return {
    n: values.length,
    min: sorted[0],
    p50: percentile(0.5),
    p95: percentile(0.95),
    p99: percentile(0.99),
    max: sorted.at(-1),
  };
}
export async function load(trust) {
  signature(trust);
  checkRollback(json("evidence/stale.json"));
  const seen = new Set(),
    all = [];
  for (const [lab, first, last] of [
    ["a", 1, 12],
    ["b", 13, 20],
  ]) {
    const strategies = await checkModel("evidence/" + lab + "/model");
    for (let seed = first; seed <= last; seed++) {
      const r = json("evidence/" + lab + "/" + seed + ".json");
      assert.equal(r.seed, seed);
      assert.equal(r.inferenceMs > 0, seed === first);
      checkIncident(r, strategies, seen);
      all.push({ ...r, lab: lab.toUpperCase() });
    }
  }
  return all;
}
export function summarize(all) {
  return {
    incidents: all.length,
    branches: all.flatMap((r) => r.trials).length,
    rejected: all.flatMap((r) => r.trials).filter((t) => t.reasons.length)
      .length,
    oldRowsCorrected: all.reduce((n, r) => n + r.incident.wrong, 0),
    queued: all.reduce((n, r) => n + r.journal.accepted, 0),
    rowsVerified: all.reduce((n, r) => n + r.final.count, 0),
    phasesMs: {
      capture: distribution(all.map((r) => r.captureMs)),
      inference: distribution(
        all.filter((r) => r.inferenceMs).map((r) => r.inferenceMs),
      ),
      queue100: distribution(all.flatMap((r) => r.journal.timings)),
      primaryActivation: distribution(all.map((r) => r.routes[0].ms)),
      allRouteChanges: distribution(
        all.flatMap((r) => r.routes.map((s) => s.ms)),
      ),
      warmRecovery: distribution(
        all.filter((r) => !r.inferenceMs).map((r) => r.recoveryMs),
      ),
      recovery: distribution(all.map((r) => r.recoveryMs)),
      entireDrill: distribution(all.map((r) => r.totalMs)),
    },
  };
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const all = await load(
    process.argv[2] ? readFileSync(process.argv[2], "utf8") : undefined,
  );
  console.log(JSON.stringify(summarize(all), null, 2));
}
