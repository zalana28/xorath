import { mkdirSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import {
  checkFile,
  artifact,
  metrics,
  SHA,
  type Platform,
  type Context,
} from "./engine.ts";
import { mutate, first } from "./strategy.ts";

// Wait for every in-flight operation before global cleanup, including on failure.
export async function schedule<T>(
  count: number,
  width: number,
  task: (index: number) => Promise<T>,
) {
  assert(Number.isInteger(count) && count >= 1 && count <= 46);
  assert(width === 1 || width === 2);
  const results: T[] = new Array(count);
  let cursor = 0,
    stopped = false;
  const worker = async () => {
    while (!stopped && cursor < count) {
      const i = cursor++;
      try {
        results[i] = await task(i);
      } catch (error) {
        stopped = true;
        throw error;
      }
    }
  };
  const complete = await Promise.allSettled(
    Array.from({ length: width }, worker),
  );
  for (const item of complete)
    if (item.status === "rejected") throw item.reason;
  return results;
}

export async function group(
  ctx: Context,
  p: Platform,
  count: number,
  width: 1 | 2,
  sequence: number,
) {
  assert.equal(p.name, "virtax");
  assert.notEqual(process.env.FORKLINE_IO, "cold");
  const strategy = mutate(first[0])[0];
  const t0 = performance.now();
  const rows = await schedule(count, width, async (index) => {
    ctx.signal.throwIfAborted();
    const start = performance.now();
    const dir = join(ctx.dir, "trial-" + sequence + "-" + index);
    mkdirSync(dir, { mode: 0o700 });
    const preflightMs = await p.bench(strategy, dir);
    checkFile(artifact(dir, "bench.csv"), SHA.clean);
    const ms = metrics(dir, "bench").ms;
    const row = {
      index,
      startMs: start - t0,
      wallMs: performance.now() - start,
      preflightMs,
      ms,
      checksum: SHA.clean,
    };
    ctx.notify("Task verified", { sequence, ...row });
    return row;
  });
  return { sequence, width, rows, elapsedMs: performance.now() - t0 };
}
