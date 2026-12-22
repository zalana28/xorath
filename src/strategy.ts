import {
  artifact,
  metrics,
  checkFile,
  SHA,
  type Context,
  type Platform,
  type Strategy,
} from "./engine.ts";
import { randomInt } from "node:crypto";
export const first: Strategy[] = [
  ["A", 1, 1],
  ["B", 2, 1],
  ["C", 1, 1000],
  ["D", 1, 1000],
].map(([id, workers, batch]) => ({
  id: String(id),
  kind: "hash",
  batch: Number(batch),
  workers: Number(workers),
  adaptive: id === "D",
}));
export const median = (v: number[]) => {
  const a = v.slice().sort((x, y) => x - y),
    n = a.length;
  return (a[Math.floor((n - 1) / 2)] + a[n >> 1]) / 2;
};
export function mutate(parent: Strategy) {
  if (!first.some((s) => JSON.stringify(s) === JSON.stringify(parent)))
    throw Error("Unapproved strategy");
  const single = {
    workers: 1,
    batch: 1,
    adaptive: false,
    reader: "block-v1" as const,
  };
  const a = [
    { ...single, kind: "dense" as const },
    { ...single, kind: "hash" as const },
    { ...parent, kind: "dense" as const },
  ];
  return a.map((v, i) => ({ ...v, id: "M" + (i + 1), parent: parent.id }));
}
export function priority(
  wins: number,
  total: number,
  gain: number,
  cost: number,
) {
  if (
    !Number.isFinite(cost) ||
    cost <= 0 ||
    total < 3 ||
    wins < 0 ||
    wins > total ||
    gain < 0
  )
    return null;
  return (((wins + 1) / (total + 2)) * gain) / cost;
}
export function allowed(
  cap: number,
  spent: number,
  active: number,
  reserve: number,
  cost: number,
) {
  return (
    [cap, spent, active, reserve, cost].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) &&
    cost > 0 &&
    cost <= cap - spent - active - reserve
  );
}
export function verdict(pairs: { control: number; candidate: number }[]) {
  const gains = pairs.map(
    ({ control, candidate }) => 100 * (1 - candidate / control),
  );
  const gain = median(gains),
    wins = gains.filter((x) => x > 0).length;
  return {
    gain,
    wins,
    confirmed: gains.length === 5 && wins >= 4 && gain >= 5,
  };
}
export async function benchmark(
  ctx: Context,
  p: Platform,
  maxRuns: number,
  seed = randomInt(1, 2 ** 30),
) {
  if (!Number.isInteger(maxRuns) || maxRuns < 34 || maxRuns > 46)
    throw Error("Benchmark budget must be 34–46 executions");
  const runs: any[] = [],
    decisions: any[] = [];
  let rand = seed;
  const next = () => {
    rand = (Math.imul(rand, 1664525) + 1013904223) >>> 0;
    return rand / 4294967296;
  };
  async function trial(s: Strategy, phase: string, round: number) {
    ctx.signal.throwIfAborted();
    if (!allowed(maxRuns, runs.length, 0, phase === "validation" ? 0 : 10, 1))
      throw Error("Run quota exhausted");
    ctx.notify("Running " + s.id, { phase, round, count: runs.length });
    const started = performance.now();
    const preflightMs = await p.bench(s);
    checkFile(artifact(ctx.dir, "bench.csv"), SHA.clean);
    const stat = metrics(ctx.dir, "bench");
    const row = {
      ...stat,
      preflightMs,
      wallMs: performance.now() - started,
      id: s.id,
      phase,
      round,
      checksum: SHA.clean,
      throughput: 1e9 / stat.ms,
    };
    runs.push(row);
    return row;
  }
  async function screen(list: Strategy[], phase: string) {
    for (const s of list) await trial(s, "warmup-" + phase, 0);
    for (let i = 1; i <= 3; i++) {
      const order = list
        .map((s) => ({ s, k: next() }))
        .sort((a, b) => a.k - b.k);
      for (const { s } of order) await trial(s, phase, i);
    }
    return list.map((s) => {
      const r = runs.filter((x) => x.phase === phase && x.id === s.id);
      return {
        ...s,
        phase,
        ms: median(r.map((x) => x.ms)),
        rss: Math.max(...r.map((x) => x.rssKiB)),
        cpu: median(r.map((x) => x.cpuMs)),
      };
    });
  }
  function select(rows: Awaited<ReturnType<typeof screen>>) {
    const min = Math.min(...rows.map((x) => x.ms));
    return rows
      .filter((r) => r.ms < 1.05 * min)
      .sort(
        (a, b) => a.rss - b.rss || a.cpu - b.cpu || a.id.localeCompare(b.id),
      )[0];
  }
  const g1 = await screen(first, "G1");
  const parent = first.find((s) => s.id === select(g1).id)!;
  const pool =
    parent.id === "A" || maxRuns < 38 ? [first[0]] : [first[0], parent];
  for (const s of mutate(parent)) {
    const accepted = allowed(maxRuns, runs.length, pool.length * 4, 10, 4);
    decisions.push({
      id: s.id,
      accepted,
      units: 4,
      reason: !accepted
        ? "Validation reserve"
        : s.id === "M1"
          ? "Block reader and dense storage"
          : s.id === "M2"
            ? "Block reader with hash control"
            : "Dense storage with parent reader",
    });
    if (accepted) pool.push(s);
  }
  const g2 = await screen(pool, "G2");
  const choice = select(g2.filter((s) => s.id !== "A"));
  const final = pool.find((s) => s.id === choice.id)!;
  const pairs = [];
  for (let i = 1; i <= 5; i++) {
    const data: Record<string, number> = {};
    for (const s of i % 2 ? [first[0], final] : [final, first[0]])
      data[s.id] = (await trial(s, "validation", i)).ms;
    pairs.push({ control: data.A, candidate: data[final.id] });
  }
  return {
    protocol: "reader-v2",
    inputPolicy:
      process.env.FORKLINE_IO === "cold" ? "first-read" : "sha256-before-trial",
    wallVerdict: verdict(
      pairs.map((_, k) => {
        const pair = runs.filter(
          (r) => r.phase === "validation" && r.round === k + 1,
        );
        return {
          control: pair.find((r) => r.id === "A").wallMs,
          candidate: pair.find((r) => r.id === final.id).wallMs,
        };
      }),
    ),
    platform: p.name,
    kind: "benchmark" as const,
    g1,
    g2,
    parent: parent.id,
    final: final.id,
    pairs,
    verdict: verdict(pairs),
    seed,
    decisions,
    maxRuns,
    runs,
  };
}
