import { createHash, randomInt, randomUUID } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import {
  readFileSync as read,
  existsSync,
  rmSync,
  mkdirSync,
  writeFileSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { createInterface } from "node:readline";
import { performance } from "node:perf_hooks";
import os from "node:os";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
export const ROOT = resolve(".runtime"),
  bin = join(ROOT, "runner");
export const SHA = {
  input: "b25dbde523d9bc63a4422b97e7088c3637fab09f8694e0d2540dd8f0579cb5d4",
  clean: "2b448c3379502921e1156e2d6cbb2afb8882b6c6db51e06b9e11d18ed65da3c3",
  prefix: "d099444ca6c9b2e295d3122dff53022bfc372bcf2fd80fec3dd5eba7cbeb7a55",
};
export const hash = (v: string | Buffer) =>
  createHash("sha256").update(v).digest("hex");
export function checkFile(b: Buffer, expected: string) {
  if (hash(b) !== expected) throw Error("Output checksum rejected");
}
export const group = (i: number) => (37 * i + 17) % 1000;
export const amount = (i: number) => 1 + ((7919 * i + 23) % 100000);
export type Edit = { index: number; delta: number };
export function validate(e: Edit) {
  if (
    !e ||
    Object.keys(e).sort().join() !== "delta,index" ||
    !Number.isInteger(e.index) ||
    e.index < 500000 ||
    e.index >= 1e6 ||
    !Number.isSafeInteger(e.delta) ||
    !e.delta ||
    amount(e.index) + e.delta < 1 ||
    amount(e.index) + e.delta > 100000
  )
    throw Error(
      "Choose index 500000–999999 and a non-zero change keeping the amount between 1 and 100000 cents.",
    );
  return e;
}
export function randomEdit() {
  let index = randomInt(500000, 1000000);
  let a = amount(index);
  return {
    index,
    delta: a <= 37 ? 37 : a > 99963 ? -37 : randomInt(2) ? 37 : -37,
  };
}
const totals = new Float64Array(1000);
for (let i = 0; i < 1000000; i++) totals[group(i)] += amount(i);
export function expected(e: Edit) {
  return Array.from(
    totals,
    (s, k) => k + ",1000," + (s + (k === group(e.index) ? e.delta : 0)) + "\n",
  ).join("");
}
export type Probe = { m: number; different: boolean; lo: number; hi: number };
export type Stats = {
  ms: number;
  cpuMs: number;
  rssKiB: number;
  pid: number;
  marker?: string;
  offset?: number;
  batches?: number;
  batchChanges?: number[];
};
export type Strategy = {
  id: string;
  kind: "hash" | "dense";
  batch: number;
  workers: number;
  adaptive: boolean;
  parent?: string;
  reader?: "block-v1";
};
export function commandFor(s: Strategy) {
  const kind = s.reader ? s.kind + "-block" : s.kind;
  return [kind, s.workers, s.batch, Number(s.adaptive)].join(" ");
}
export type EventFn = (what: string, info?: Record<string, unknown>) => void;
export type Context = {
  session?: string;
  dir: string;
  signal: AbortSignal;
  notify: EventFn;
};
export type Platform = {
  name: string;
  prepare: () => Promise<void>;
  branches: (e: Edit) => Promise<void>;
  bench: (s: Strategy, outputDir?: string) => Promise<number>;
  close: () => Promise<void>;
};
export const run = promisify(execFile);
export function environment() {
  return {
    platform: os.platform(),
    arch: os.arch(),
    kernel: os.release(),
    model: os.cpus()[0]?.model,
    logical: os.availableParallelism(),
    node: process.version,
    runnerSource: hash(read("native/engine.cpp")),
    lock: hash(read("package-lock.json")),
  };
}
export function local({ dir, signal, notify }: Context): Platform {
  const opts = {
    cwd: dir,
    env: { NODE_ENV: "production" as const, LC_ALL: "C" },
    timeout: 120000,
    signal,
  };
  return {
    name: "local",
    async prepare() {
      await run(bin, ["generate"], opts);
      checkFile(read(join(dir, "txn.csv")), SHA.input);
      notify("Dataset verified", { input: SHA.input });
    },
    async branches(edit) {
      await new Promise<void>((res, rej) => {
        const child = execFile(
          bin,
          ["local"],
          { ...opts, detached: true } as any,
          (err) => (err ? rej(err) : res()),
        );
        child.stdin?.on("error", () => {});
        child.stdin?.end(edit.index + " " + edit.delta + "\n");
      });
      notify("Four local processes completed");
    },
    async bench(s, outputDir = dir) {
      assert.equal(outputDir, dir, "Isolated batches require Virtax");
      const t = performance.now();
      if (process.env.FORKLINE_IO !== "cold")
        checkFile(read(join(dir, "txn.csv")), SHA.input);
      const preflight = performance.now() - t;
      await run(bin, ["bench", commandFor(s)], opts);
      return preflight;
    },
    async close() {},
  };
}
export function workspace() {
  const dir = join(ROOT, randomUUID());
  mkdirSync(dir, { mode: 0o700, recursive: true });
  return dir;
}
export async function withPlatform<T>(
  ctx: Context,
  target: "local" | "virtax",
  fn: (p: Platform) => Promise<T>,
) {
  try {
    const p =
      target === "virtax"
        ? (await import("./virtax.ts")).createVirtax(ctx)
        : local(ctx);
    try {
      await p.prepare();
      ctx.signal.throwIfAborted();
      return await fn(p);
    } finally {
      await p.close();
      ctx.notify("Execution resources released");
    }
  } finally {
    rmSync(ctx.dir, { recursive: true, force: true });
  }
}
export async function seek(
  delta: number,
  probe: (m: number) => boolean,
  ctx: Context,
  delay = 0,
) {
  const file = resolve("src/seeker.mjs");
  const proc = spawn(
    process.execPath,
    ["--permission", "--allow-fs-read=" + file, file],
    {
      cwd: ctx.dir,
      env: { NODE_ENV: "production" },
      stdio: ["pipe", "pipe", "pipe"],
      timeout: 20000,
      signal: ctx.signal,
    },
  );
  proc.on("error", () => {});
  proc.stdin.on("error", () => {});
  const steps: Probe[] = [];
  let lo = 500000,
    hi = 999999;
  const lines = createInterface({ input: proc.stdout });
  try {
    proc.stdin.write(delta + "\n");
    for await (const message of lines) {
      ctx.signal.throwIfAborted();
      const [op, v, d] = message.split(" "),
        m = Number(v);
      if (op === "ANSWER") {
        assert(
          lo === hi && m === lo && Number(d) === delta,
          "Answer inconsistent with trace",
        );
        ctx.notify("Answer locked", { count: steps.length });
        return { steps, index: m, delta: Number(d) };
      }
      assert(
        op === "Q" &&
          m === Math.floor((lo + hi) / 2) &&
          m < hi &&
          steps.length < 19,
        "Probe not permitted",
      );
      const different = probe(m);
      if (different) hi = m;
      else lo = m + 1;
      const step = { m, different, lo, hi };
      steps.push(step);
      ctx.notify("Probe", { step });
      if (delay) await sleep(delay, null, { signal: ctx.signal });
      proc.stdin.write(different ? "DIFF\n" : "SAME\n");
    }
    throw Error("Investigator exited without a locked answer");
  } finally {
    proc.stdin.end();
    if (proc.exitCode === null) proc.kill();
  }
}
export function artifact(dir: string, name: string) {
  return read(join(dir, name));
}
export function metrics(dir: string, k: string): Stats {
  const row = JSON.parse(artifact(dir, k + ".json").toString());
  assert(
    Number.isFinite(row.ms) && row.ms > 0 && row.cpuMs >= 0 && row.rssKiB > 0,
  );
  return row;
}
export async function challenge(
  ctx: Context,
  p: Platform,
  edit: Edit,
  pace = 0,
) {
  validate(edit);
  const { dir, notify } = ctx,
    start = performance.now();
  notify("Preparing checkpoint", { atRow: 500000 });
  await p.branches(edit);
  checkFile(artifact(dir, "prefix.csv"), SHA.prefix);
  const marker = artifact(dir, "P50").toString();
  const branches = ["H", "D", "J", "R"].map((id) => {
    const row = metrics(dir, id);
    assert(
      row.marker === marker && row.offset === 8278365,
      "Checkpoint mismatch",
    );
    const csv = artifact(dir, id + ".csv");
    if (id !== "J") checkFile(csv, SHA.clean);
    return { id, ...row, checksum: hash(csv) };
  });
  if (p.name === "local")
    assert.equal(new Set(branches.map((b) => b.pid)).size, 4);
  const baseline = artifact(dir, "D.bin"),
    changed = artifact(dir, "J.bin");
  assert(baseline.length === 4000008 && changed.length === 4000008);
  const diff = (offset: number) =>
    Number(
      changed.readBigInt64LE(offset * 8) - baseline.readBigInt64LE(offset * 8),
    );
  const delta = diff(500000);
  assert(delta !== 0);
  const branchMs = performance.now() - start;
  notify("Branch outputs collected", {
    branches: branches.map(({ id, ms }) => ({ id, ms })),
    delta,
  });
  const result = await seek(
    delta,
    (m) => diff(m - 500000 + 1) !== 0,
    ctx,
    pace,
  );
  assert(
    result.index === edit.index && result.delta === edit.delta,
    "Incorrect answer",
  );
  assert.equal(
    artifact(dir, "J.csv").toString(),
    expected(edit),
    "Edited output failed independent verification",
  );
  notify("Choice revealed and checked");
  return {
    kind: "challenge" as const,
    platform: p.name,
    answers: result,
    branches,
    checkpoint: { rows: 500000, marker, checksum: SHA.prefix },
    branchMs,
    group: group(edit.index),
    before: amount(edit.index),
    after: amount(edit.index) + delta,
    clean: true,
  };
}
