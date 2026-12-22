import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { schedule } from "../src/batch.ts";

test("Batch output keeps input order with two simultaneous tasks", async () => {
  let live = 0,
    peak = 0;
  const calls: number[] = [];
  const output = await schedule(10, 2, async (i) => {
    calls.push(i);
    peak = Math.max(peak, ++live);
    await wait(i === 0 ? 25 : 1);
    live--;
    return i * i;
  });
  assert.equal(peak, 2);
  assert.equal(live, 0);
  assert.deepEqual(
    calls,
    Array.from({ length: 10 }, (_, i) => i),
  );
  assert.deepEqual(
    output,
    calls.map((i) => i * i),
  );
});
test("Failure stops admission and waits for active cleanup", async () => {
  const log: string[] = [];
  await assert.rejects(
    schedule(5, 2, async (i) => {
      log.push("start " + i);
      if (i === 0) {
        await wait(1);
        throw new Error("trial failed");
      }
      await wait(20);
      log.push("finished " + i);
    }),
    /trial failed/,
  );
  assert.deepEqual(log, ["start 0", "start 1", "finished 1"]);
});
test("Reject invalid concurrency and trial limits before dispatch", async () => {
  let called = false;
  for (const [n, w] of [
    [0, 1],
    [47, 2],
    [1, 3],
    [10, 0],
    [1.5, 1],
    [5, 1.5],
  ])
    await assert.rejects(
      schedule(n, w, async () => {
        called = true;
      }),
    );
  assert.equal(called, false);
});

import { readFileSync } from "node:fs";
import { verifyBatch } from "../src/batchEvidence.ts";
import { seal } from "../src/evidence.ts";

const archived = () =>
  JSON.parse(readFileSync("evidence/e2e/batch-cold-1.json", "utf8"));
test("Lifecycle clock rejects a mixed time origin even with a fresh digest", () => {
  const good = archived();
  assert.equal(verifyBatch(good).groups[0].rows.length, 10);
  good.record.result.cleanupMs = -1;
  assert.throws(
    () => verifyBatch(seal(good.record)),
    /Invalid lifecycle timing/,
  );
});
test("Batch rejects overlap in serial groups and rejects a missing digest", () => {
  const a = archived().record;
  a.result.groups[0].rows[1].startMs = 0;
  a.events.find(
    (e: any) => e.what === "Task verified" && e.index === 1,
  ).startMs = 0;
  assert.throws(() => verifyBatch(seal(a)), /Wrong peak concurrency/);
  const b = archived().record;
  delete b.events.find((e: any) => e.what === "Trial retired").sha256;
  assert.throws(() => verifyBatch(seal(b)));
});
