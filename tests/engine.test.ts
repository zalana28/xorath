import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import {
  SHA,
  validate,
  checkFile,
  withPlatform,
  workspace,
  challenge,
  seek,
  bin,
  run,
} from "../src/engine.ts";
import {
  allowed,
  priority,
  verdict,
  mutate,
  first,
  benchmark,
} from "../src/strategy.ts";
import { seal, verify } from "../src/evidence.ts";
import { ready } from "../src/virtax.ts";
function context() {
  const events: any[] = [];
  return {
    events,
    dir: workspace(),
    signal: AbortSignal.timeout(30000),
    notify: (what: string, info: any = {}) => events.push({ what, ...info }),
  };
}
test("input rejects injected fields, zero, out-of-bounds, overflow and fractional edits", () => {
  for (const e of [
    { index: 499999, delta: 1 },
    { index: 1e6, delta: 1 },
    { index: 500000, delta: 0 },
    { index: 500000, delta: -24 },
    { index: 500000, delta: 100000 },
    { index: 500000.3, delta: 3 },
    { index: 500000, delta: 1, cmd: "x" },
  ])
    assert.throws(() => validate(e));
  assert.throws(() => mutate({ ...first[1], workers: 4 }));
});
test("exhaustive partition count for all 500,000 positions", () => {
  let count = 0;
  for (let i = 500000; i < 1e6; i++) {
    let l = 500000,
      h = 999999,
      q = 0;
    while (l < h) {
      const m = Math.floor((l + h) / 2);
      if (i <= m) h = m;
      else l = m + 1;
      q++;
    }
    assert(l === i && q <= 19);
    if (q === 19) count++;
  }
  assert.equal(count, 475712);
});
for (const [index, delta] of [
  [500000, 1],
  [731042, 37],
  [999999, -1],
])
  test("native fork with isolated investigator " + index, async () => {
    const ctx = context();
    const result = await withPlatform(ctx, "local", (p) =>
      challenge(ctx, p, { index, delta }),
    );
    assert.equal(result.answers.index, index);
    assert(!existsSync(ctx.dir));
    assert.equal(result.answers.delta, delta);
    assert.equal(result.branches[3].checksum, SHA.clean);
    const data = seal({
      version: "forkline-3",
      platform: "local",
      dataset: SHA.input,
      result,
      events: ctx.events,
    });
    assert(verify(data));
    data.record.result.answers.index++;
    assert.throws(() => verify(data));
    assert.throws(() => verify(seal(data.record)));
  });
test("wrong data and off-by-one resume are rejected", async () => {
  assert.throws(() => checkFile(Buffer.from("0,1000,0"), SHA.clean));
  const ctx = context();
  await withPlatform(ctx, "local", async () => {
    for (const k of ["1", "-1"])
      await assert.rejects(
        run(bin, ["local", k], { cwd: ctx.dir, timeout: 1000 }),
        /sequence/,
      );
  });
});
test("cancelled work releases storage", async () => {
  const ctx = { ...context(), signal: AbortSignal.abort() };
  await assert.rejects(
    withPlatform(ctx, "local", (p) =>
      challenge(ctx, p, { index: 500001, delta: 2 }),
    ),
  );
  assert(!existsSync(ctx.dir));
});
test("benchmark reserves validation, generates dense child and verifies independent evidence", async () => {
  const ctx = context();
  const result = await withPlatform(ctx, "local", (p) =>
    benchmark(ctx, p, 34, 111),
  );
  assert.equal(result.pairs.length, 5);
  assert.equal(result.runs.filter((x) => x.phase === "validation").length, 10);
  assert(result.g2.some((s) => s.kind === "dense") && result.runs.length <= 34);
  assert(
    verify(
      seal({
        version: "forkline-3",
        platform: "local",
        dataset: SHA.input,
        result,
        events: ctx.events,
      }),
    ),
  );
});
test("cost ceiling and confidence are independent", () => {
  assert(allowed(1200, 400, 50, 250, 500));
  assert(!allowed(1200, 400, 50, 250, 501));
  assert(!allowed(1200, 0, 0, 0, NaN));
  assert(priority(1, 3, 6, 100)! > priority(2, 4, 8, 220)!);
  assert.equal(priority(0, 2, 0, 10), null);
  assert(!verdict(Array(5).fill({ control: 100, candidate: 99 })).confirmed);
  assert(verdict(Array(5).fill({ control: 100, candidate: 90 })).confirmed);
});
import { readFileSync } from "node:fs";
test("archive: distinct VM, disk, network, Point and recorder lineage", () => {
  const proof = JSON.parse(
    readFileSync("evidence/virtax-challenge.json", "utf8"),
  );
  assert(verify(proof));
  for (const field of ["machine", "disk", "network", "from"]) {
    const record = structuredClone(proof.record);
    const forks = record.events.filter((e: any) => e.what === "Fork ready");
    forks[2][field] = forks[0][field];
    assert.throws(() => verify(seal(record)));
  }
  const record = structuredClone(proof.record);
  record.events = record.events.filter(
    (e: any) => e.hook !== "after-start-from-point",
  );
  assert.throws(() => verify(seal(record)));
});
test("archive: refuse an altered verdict, even with a fresh digest", () => {
  const proof = JSON.parse(
    readFileSync("evidence/virtax-benchmark.json", "utf8"),
  );
  assert(verify(proof));
  proof.record.result.verdict.confirmed =
    !proof.record.result.verdict.confirmed;
  assert.throws(() => verify(seal(proof.record)));
});
test("T11 rejects foreign operators, out-of-range keys and shell strings before dispatch", () => {
  for (const fields of [
    { kind: "unknown" },
    { key_min: -1 },
    { key_max: 1000 },
    { batch: "1; exit 1" },
    { path: "/tmp/other" },
    { workers: 0 },
  ]) {
    assert.throws(
      () => mutate({ ...first[0], ...fields } as any),
      /Unapproved/,
    );
  }
});
test("T04 rejects a changed byte from the real output", async () => {
  const ctx = context();
  await withPlatform(ctx, "local", async (p) => {
    await p.bench(first[0]);
    const buf = readFileSync(ctx.dir + "/bench.csv");
    checkFile(buf, SHA.clean);
    buf[10] ^= 1;
    assert.throws(() => checkFile(buf, SHA.clean), /checksum/);
  });
});
test("T07 a second timeout terminates the job without a third attempt", async () => {
  const { oneRetry } = await import("../src/virtax.ts");
  let count = 0;
  await assert.rejects(
    oneRetry(
      async () => {
        count++;
        throw new DOMException("expired", "TimeoutError");
      },
      () => {},
    ),
    /expired/,
  );
  assert.equal(count, 2);
});
