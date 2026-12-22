import { hash, SHA, group, amount, expected, validate } from "./engine.ts";
import assert from "node:assert/strict";
function stable(x: any): string {
  if (Array.isArray(x)) return "[" + x.map(stable).join(",") + "]";
  if (x !== null && typeof x === "object")
    return (
      "{" +
      Object.keys(x)
        .sort()
        .map((k) => JSON.stringify(k) + ":" + stable(x[k]))
        .join(",") +
      "}"
    );
  return JSON.stringify(x);
}
export function seal(data: any) {
  const record = JSON.parse(JSON.stringify(data));
  return { record, sha256: hash(stable(record)) };
}
export function verify({ record: r, sha256 }: any) {
  assert.equal(hash(stable(r)), sha256, "Changed evidence");
  assert.equal(r.version, "forkline-3");
  assert.equal(r.dataset, SHA.input);
  const x = r.result;
  assert.equal(x.platform, r.platform);
  assert(["local", "virtax"].includes(r.platform));
  const events = (name: string) => r.events.filter((e: any) => e.what === name);
  if (r.platform === "virtax") {
    const scope = events("Inventory scope"),
      empty = events("Inventory empty");
    assert(
      scope.length === 1 &&
        empty.length === 1 &&
        scope[0].session === empty[0].session &&
        empty[0].elapsedMs > 0,
    );
    assert(r.events.at(-1).what === "Execution resources released");
    assert(events("Cluster connected").length === 1);
    const pts = events("Point ready"),
      forks = events("Fork ready"),
      cold = events("Cold start ready");
    const all = [...cold, ...forks],
      hooks = events("Guest hook confirmed");
    assert(
      cold.length === 1 &&
        forks.length === (x.kind === "challenge" ? 5 : x.runs.length),
    );
    for (const key of ["machine", "disk", "network"]) {
      const ids = all.map((e) => e[key]);
      assert(ids.every(Boolean) && new Set(ids).size === all.length);
    }
    assert.deepEqual(
      pts.map((e: any) => e.stage),
      x.kind === "challenge" ? ["P0", "P50"] : ["P0"],
    );
    assert(new Set(pts.map((e: any) => e.point)).size === pts.length);
    for (const [i, pt] of pts.entries()) {
      assert(pt.captureMs > 0 && pt.point);
      assert(
        hooks.some(
          (e: any) =>
            e.stage === pt.stage &&
            e.machine === all[i].machine &&
            e.hook === "before-capture",
        ),
      );
    }
    for (const [i, f] of forks.entries()) {
      const pt = pts[x.kind === "challenge" && i > 0 ? 1 : 0];
      assert(f.from === pt.point && f.readyMs > 0);
      assert(
        hooks.some(
          (e: any) =>
            e.stage === pt.stage &&
            e.machine === f.machine &&
            e.hook === "after-start-from-point",
        ),
      );
    }
  }
  if (x.kind === "challenge") {
    let l = 500000,
      h = 999999;
    const { steps, index, delta } = x.answers;
    validate({ index, delta });
    assert(
      steps.length <= 19 && x.clean === true && x.checkpoint.rows === 500000,
    );
    assert.deepEqual(
      events("Probe").map((e: any) => e.step),
      steps,
    );
    assert.equal(events("Branch outputs collected")[0].delta, delta);
    assert.equal(events("Answer locked")[0].count, steps.length);
    for (const q of steps) {
      assert(
        l < h &&
          q.m === Math.floor((l + h) / 2) &&
          q.different === index <= q.m,
      );
      q.different ? (h = q.m) : (l = q.m + 1);
      assert(l === q.lo && h === q.hi);
    }
    assert(
      l === h &&
        l === index &&
        x.group === group(l) &&
        x.before === amount(l) &&
        x.after === amount(l) + delta,
    );
    assert.equal(x.checkpoint.checksum, SHA.prefix);
    assert.deepEqual(
      x.branches.map((b: any) => b.id),
      ["H", "D", "J", "R"],
    );
    for (const b of x.branches)
      assert(
        b.offset === 8278365 &&
          b.marker &&
          b.marker === x.checkpoint.marker &&
          b.checksum ===
            (b.id === "J" ? hash(expected({ index, delta })) : SHA.clean) &&
          b.ms > 0,
      );
    const lock = r.events.findIndex((e: any) => e.what === "Answer locked");
    assert(
      lock >= 0 &&
        lock <
          r.events.findIndex(
            (e: any) => e.what === "Choice revealed and checked",
          ),
    );
  } else {
    assert.equal(x.kind, "benchmark");
    assert(Number.isInteger(x.maxRuns) && x.maxRuns >= 34 && x.maxRuns <= 46);
    assert.deepEqual(
      x.g1.map((r: any) => r.id),
      ["A", "B", "C", "D"],
    );
    assert.equal(x.runs.length, 4 * (4 + x.g2.length) + 10);
    assert(x.g2.some((s: any) => s.kind === "dense" && s.parent === x.parent));
    assert(
      x.runs.length <= x.maxRuns &&
        x.runs.every((a: any) => a.checksum === SHA.clean && a.ms > 0),
    );
    for (const a of [...x.g1, ...x.g2]) {
      const warm = x.runs.filter(
        (r: any) => r.phase === "warmup-" + a.phase && r.id === a.id,
      );
      assert.equal(warm.length, 1);
      const v = x.runs
        .filter((m: any) => m.phase === a.phase && m.id === a.id)
        .map((m: any) => m.ms)
        .sort((a: number, b: number) => a - b);
      assert(v.length === 3 && v[1] === a.ms);
      const rows = x.runs.filter(
        (m: any) => m.phase === a.phase && m.id === a.id,
      );
      assert.deepEqual(
        rows.map((m: any) => m.round),
        [1, 2, 3],
      );
      assert.equal(a.rss, Math.max(...rows.map((m: any) => m.rssKiB)));
      assert.equal(
        a.cpu,
        rows.map((m: any) => m.cpuMs).sort((a: number, b: number) => a - b)[1],
      );
      if (a.phase === "G2" && a.id.startsWith("M")) {
        const parent = x.g1.find((v: any) => v.id === x.parent);
        if (x.protocol === "reader-v2") {
          assert.equal(a.parent, parent.id);
          assert(["M1", "M2", "M3"].includes(a.id));
          const block = a.id !== "M3";
          assert.equal(a.kind, a.id === "M2" ? "hash" : "dense");
          assert.equal(a.workers, block ? 1 : parent.workers);
          assert.equal(a.batch, block ? 1 : parent.batch);
          assert.equal(a.adaptive, block ? false : parent.adaptive);
          assert.equal(a.reader, block ? "block-v1" : undefined);
          assert(
            x.runs
              .filter((r: any) => r.id === a.id)
              .every((r: any) => r.reader === a.reader),
          );
        } else {
          assert(
            a.parent === parent.id &&
              a.workers === parent.workers &&
              a.adaptive === parent.adaptive,
          );
          const mutation: Record<string, number> = {
            M1: parent.batch,
            M2: 500,
            M3: 2000,
          };
          assert.equal(a.batch, mutation[a.id]);
          assert.equal(a.kind, a.id === "M1" ? "dense" : parent.kind);
        }
      }
    }
    function winner(rows: any[]) {
      const best = Math.min(...rows.map((a) => a.ms));
      return rows
        .filter((a) => a.ms < 1.05 * best)
        .sort(
          (a, b) => a.rss - b.rss || a.cpu - b.cpu || a.id.localeCompare(b.id),
        )[0].id;
    }
    assert.equal(winner(x.g1), x.parent);
    assert.equal(winner(x.g2.filter((s: any) => s.id !== "A")), x.final);
    assert.equal(x.pairs.length, 5);
    assert.deepEqual(
      x.g2.filter((m: any) => m.id.startsWith("M")).map((m: any) => m.id),
      x.decisions.filter((d: any) => d.accepted).map((d: any) => d.id),
    );
    assert.equal(
      x.runs.filter((m: any) => m.phase === "validation").length,
      10,
    );
    assert.equal(new Set(x.g2.map((m: any) => m.id)).size, x.g2.length);
    const gains = x.pairs
      .map((a: any, i: number) => {
        const pair = x.runs.filter(
          (m: any) => m.phase === "validation" && m.round === i + 1,
        );
        assert(
          pair.length === 2 &&
            pair[0].id === (i % 2 ? x.final : "A") &&
            pair.some((m: any) => m.id === "A" && m.ms === a.control) &&
            pair.some((m: any) => m.id === x.final && m.ms === a.candidate),
        );
        return 100 * (1 - a.candidate / a.control);
      })
      .sort((a: number, b: number) => a - b);
    if (x.inputPolicy) {
      assert(["first-read", "sha256-before-trial"].includes(x.inputPolicy));
      assert(
        x.runs.every(
          (m: any) =>
            Number.isFinite(m.preflightMs) &&
            m.preflightMs >= 0 &&
            Number.isFinite(m.wallMs) &&
            m.wallMs > m.preflightMs,
        ),
      );
      const wall = Array.from({ length: 5 }, (_, i) => {
        const pair = x.runs.filter(
          (m: any) => m.phase === "validation" && m.round === i + 1,
        );
        return (
          100 *
          (1 -
            pair.find((m: any) => m.id === x.final).wallMs /
              pair.find((m: any) => m.id === "A").wallMs)
        );
      }).sort((a, b) => a - b);
      assert.equal(x.wallVerdict.gain, wall[2]);
      assert.equal(x.wallVerdict.wins, wall.filter((g) => g > 0).length);
      assert.equal(x.wallVerdict.confirmed, wall[2] >= 5 && wall[1] > 0);
    }
    assert.equal(gains[2], x.verdict.gain);
    assert.equal(gains.filter((n: number) => n > 0).length, x.verdict.wins);
    assert.equal(gains[2] >= 5 && gains[1] > 0, x.verdict.confirmed);
  }
  return true;
}
