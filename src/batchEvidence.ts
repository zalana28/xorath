import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { SHA } from "./engine.ts";
import { seal } from "./evidence.ts";
import { median, verdict } from "./strategy.ts";

type Trial = {
  index: number;
  startMs: number;
  wallMs: number;
  ms: number;
  preflightMs: number;
  checksum: string;
};
type Group = {
  width: number;
  rows: Trial[];
  elapsedMs: number;
  sequence: number;
};
type Mode = "cold" | "pairs" | "pooled";
interface Result {
  kind: "batch";
  mode: Mode;
  batch: number;
  groups: Group[];
  strategy: string;
  setupMs: number;
  totalMs: number;
  cleanupMs: number;
}
export function plans(mode: Mode): number[][] {
  switch (mode) {
    case "cold":
      return [[1], [2], [2], [1]];
    case "pairs":
      return [
        [1, 2, 2, 1, 1, 2, 2, 1, 1, 2],
        [2, 1, 1, 2, 2, 1, 1, 2, 2, 1],
      ];
    case "pooled":
      return [[2, 2]];
    default:
      throw Error("Invalid batch mode");
  }
}
export function verifyBatch(proof: any): Result {
  const { record, sha256 } = proof;
  assert.equal(sha256, seal(record).sha256, "Changed evidence");
  assert.equal(record.version, "forkline-batch-1");
  assert.equal(record.dataset, SHA.input);
  assert.equal(record.platform, "virtax");
  const r: Result = record.result;
  assert(r.kind === "batch" && r.strategy === "M1");
  const expected = plans(r.mode)[r.batch - 1];
  assert(expected && Number.isInteger(r.batch));
  assert.deepEqual(
    r.groups.map((g) => g.width),
    expected,
  );
  assert(
    r.setupMs > 0 && r.cleanupMs > 0 && Number.isFinite(r.totalMs),
    "Invalid lifecycle timing",
  );
  const duration = r.groups.reduce((s, g) => s + g.elapsedMs, 0);
  assert(
    r.totalMs >= r.setupMs + r.cleanupMs + duration &&
      r.totalMs - r.setupMs - r.cleanupMs - duration < 1000,
    "Inconsistent total time",
  );
  const events = (what: string) =>
    record.events.filter((e: any) => e.what === what);
  const end = record.events.at(-2);
  assert(
    end.what === "Inventory empty" &&
      end.session === "fl-" + record.id &&
      record.events.at(-1).what === "Execution resources released",
  );
  assert(Math.abs(end.elapsedMs - r.totalMs) < 2000);
  const forks = events("Fork ready"),
    retired = events("Trial retired"),
    checks = events("Task verified");
  const n = r.mode === "cold" ? 10 : 20;
  assert(forks.length === n && retired.length === n && checks.length === n);
  const point = events("Point ready"),
    source = events("Cold start ready");
  assert(point.length === 1 && point[0].stage === "P0" && source.length === 1);
  for (const k of ["disk", "network", "machine"]) {
    const values = [...source, ...forks].map((e) => e[k]);
    assert(values.every(Boolean) && new Set(values).size === n + 1);
  }
  for (const fork of forks) {
    assert(fork.from === point[0].point && fork.marker === source[0].marker);
    assert(
      events("Guest hook confirmed").some(
        (h: any) =>
          h.machine === fork.machine && h.hook === "after-start-from-point",
      ),
    );
    assert(
      retired.some(
        (e: any) =>
          e.machine === fork.machine &&
          e.storage === "disk" &&
          e.sha256 === SHA.input,
      ),
    );
  }
  for (const [j, g] of r.groups.entries()) {
    assert(g.sequence === j && g.rows.length === (r.mode === "pairs" ? 2 : 10));
    for (const [index, t] of g.rows.entries()) {
      assert(
        t.index === index &&
          t.checksum === SHA.clean &&
          t.ms > 0 &&
          t.preflightMs > 0 &&
          t.wallMs > t.ms + t.preflightMs,
      );
      assert(t.startMs >= 0 && t.startMs + t.wallMs <= g.elapsedMs);
      const hit = checks.find(
        (e: any) => e.index === index && e.sequence === j,
      );
      assert(hit && Object.entries(t).every(([k, v]) => hit[k] === v));
    }
    const peak = Math.max(
      ...g.rows.map(
        (t) =>
          g.rows.filter(
            (x) => x.startMs <= t.startMs && x.startMs + x.wallMs > t.startMs,
          ).length,
      ),
    );
    assert.equal(peak, g.width, "Wrong peak concurrency");
  }
  return r;
}
export function batchSummary(folder = "evidence/e2e") {
  const all: Result[] = [];
  for (const mode of ["pairs", "cold", "pooled"] as const) {
    for (const i of plans(mode).keys()) {
      const path = folder + "/batch-" + mode + "-" + (i + 1) + ".json";
      if (!existsSync(path)) return null;
      const r = verifyBatch(JSON.parse(readFileSync(path, "utf8")));
      assert(r.batch === i + 1 && r.mode === mode);
      all.push(r);
    }
  }
  const pairs = all.slice(0, 2);
  const [a, b, c, d, pooled] = all.slice(2);
  const groups = pairs.flatMap((x) => x.groups);
  const stats = (width: number) => {
    const selected = groups.filter((g) => g.width === width);
    return {
      pair: median(selected.map((g) => g.elapsedMs)),
      vm: median(selected.flatMap((g) => g.rows.map((t) => t.wallMs))),
    };
  };
  return {
    outcomes: pairs.map((x) =>
      verdict(
        Array.from({ length: 5 }, (_, i) => {
          const two = x.groups.slice(2 * i, 2 * i + 2);
          return {
            control: two.find((g) => g.width === 1)!.elapsedMs,
            candidate: two.find((g) => g.width === 2)!.elapsedMs,
          };
        }),
      ),
    ),
    serial: stats(1),
    parallel: stats(2),
    separate: a.totalMs + d.totalMs,
    concurrent: b.totalMs + c.totalMs,
    pooled: pooled.totalMs,
  };
}
