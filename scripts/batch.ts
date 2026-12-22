import { plans as schedules, verifyBatch } from "../src/batchEvidence.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import {
  SHA,
  workspace,
  withPlatform,
  environment,
  type Context,
} from "../src/engine.ts";
import { group } from "../src/batch.ts";
import { seal } from "../src/evidence.ts";
assert.equal(process.env.FORKLINE_LAB, "isolated");
assert.notEqual(process.env.FORKLINE_IO, "cold");
const mode = process.argv[2];
assert(
  mode === "cold" || mode === "pairs" || mode === "pooled",
  "Choose pairs, cold or pooled",
);
const plans = schedules(mode);
for (const i of plans.keys())
  assert(
    !existsSync("batch-" + mode + "-" + (i + 1) + ".json"),
    "Archive previous batches first",
  );
for (const [i, plan] of plans.entries()) {
  const id = randomUUID(),
    events: any[] = [];
  const t0 = performance.now();
  const ctx: Context = {
    session: "fl-" + id,
    dir: workspace(),
    signal: AbortSignal.timeout(900000),
    notify(what, fields = {}) {
      events.push({ at: new Date().toISOString(), what, ...fields });
    },
  };
  let setupMs = 0,
    finish = 0;
  const groups = await withPlatform(ctx, "virtax", async (p) => {
    setupMs = performance.now() - t0;
    const completed = [];
    for (const [k, width] of plan.entries()) {
      assert(width === 1 || width === 2);
      const result = await group(ctx, p, mode === "pairs" ? 2 : 10, width, k);
      completed.push(result);
      console.log(mode, i + 1, k, width, result.elapsedMs.toFixed(1));
    }
    finish = performance.now() - t0;
    return completed;
  });
  const totalMs = performance.now() - t0;
  const cleanupMs = totalMs - finish;
  assert(cleanupMs > 0 && setupMs > 0);
  assert(
    totalMs >=
      setupMs + cleanupMs + groups.reduce((sum, g) => sum + g.elapsedMs, 0),
  );
  const result = {
    kind: "batch",
    mode,
    batch: i + 1,
    strategy: "M1",
    groups,
    setupMs,
    totalMs,
    cleanupMs,
  };
  const proof = seal({
    version: "forkline-batch-1",
    id,
    platform: "virtax",
    dataset: SHA.input,
    controller: environment(),
    events,
    result,
  });
  verifyBatch(proof);
  writeFileSync(
    "batch-" + mode + "-" + (i + 1) + ".json",
    JSON.stringify(proof, null, 2) + "\n",
    { flag: "wx" },
  );
  console.log("Batch completed", mode, i + 1, id, totalMs);
}
