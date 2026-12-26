import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { decide, digest } from "../decide.mjs";

const prefix = Array.from({ length: 64 }, (_, i) => [
  "café",
  "ref-" + i,
  100 + i,
]);
const quote = [21870, 41];
const cases = JSON.parse(
  execFileSync(
    "python3",
    [
      "-B",
      "-c",
      `
from workload import *
prefix=json.loads(sys.stdin.read())
cases=[]
for p in range(9):
    with closing(ledger(":memory:",prefix)) as db:
        cases.append(settle(db,prefix,[21870,41],p))
print(json.dumps(cases))
`,
    ],
    { cwd: new URL("../", import.meta.url), input: JSON.stringify(prefix) },
  ),
);

function fixture(plans = [5, 7]) {
  const checkpoint = {
    prefix: digest(prefix),
    pending: 64,
    transaction: true,
    dealer: 202,
    queued: 4,
    quote: digest(quote),
  };
  const parked = {
    phase: "parked",
    checkpoint,
    pid: 101,
    count: plans.length,
    commitment: digest("frame"),
  };
  const branches = plans.map((plan, index) => {
    const result = structuredClone(cases[plan]);
    const nonce = digest(index);
    const vm = "mch_" + index;
    const reply = {
      ...parked,
      phase: "proposed",
      index,
      machine: vm,
      source: "mch_origin",
      resumed_pid: 101,
      marker: "frame",
      nonce,
      result,
      receipt: digest(result),
    };
    return {
      index,
      vm,
      network: "nt_" + index,
      disk: "d_" + index,
      reply,
      nonce,
      events: [
        { moment: "before-capture", commitment: parked.commitment },
        { moment: "after-start-from-point", phase: "clone" },
      ],
    };
  });
  return {
    prefix,
    parked,
    branches,
    source: "mch_origin",
    point: "pnt_sample",
  };
}
test("all eight SQLite imports, same rows but different outcome", () => {
  const raw = fixture([0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(cases[5].rows, cases[7].rows);
  const out = decide(raw);
  assert.deepEqual(out.eligible, [7]);
  assert.match(out.rejected[5].reason, /changed amount/);
});
test("tie is stable across arrival order and an importer failure", () => {
  const raw = fixture([5, 8, 7]);
  raw.branches[0] = { index: 0, failure: "VM stopped" };
  assert.deepEqual(decide(raw).eligible, [1, 2]);
  raw.branches.reverse();
  assert.equal(decide(raw).winner.index, 1);
});
test("zero matches means abstain", () =>
  assert.equal(decide(fixture([1, 5, 6])).winner, null));
test("duplicate VM identity fails closed", () => {
  const r = fixture();
  r.branches[0].vm = r.branches[1].vm;
  assert.throws(() => decide(r), /duplicate/);
});
for (const [label, change] of Object.entries({
  "409 that still wrote": (p) => (p.result.trace[1].writes = 1),
  "conflict changed state": (p) => (p.result.trace[1].after = "x"),
  "missing challenge": (p) => p.result.trace.splice(1, 1),
  "invented 409": (p) => (p.result.trace[0].status = 409),
  "rewritten history": (p) => p.result.rows[2][2]++,
  "wrong venue quote": (p) => p.result.quote[1]++,
  "unexplained row": (p) => p.result.rows.push(["x", "y", 1]),
  "wrong guest": (p) => (p.machine = "mch_other"),
  "wrong PID": (p) => (p.resumed_pid = 200),
  "wrong marker": (p) => (p.marker = "other"),
  "wrong nonce": (p) => (p.nonce = "stale"),
  "open transaction": (p) => (p.result.transaction = true),
}))
  test("refuse " + label + " even with a recomputed receipt", () => {
    const raw = fixture([7, 8]),
      p = raw.branches[0].reply;
    change(p);
    p.receipt = digest(p.result);
    assert.deepEqual(decide(raw).eligible, [1]);
  });

test("only remaining legal owners qualify and exhausting them abstains", () => {
  const raw = fixture([5, 8, 7]);
  const first = decide(raw).winner;
  const second = decide(raw, [first.vm]);
  assert.deepEqual(second.eligible, [2]);
  assert.equal(second.winner.index, 2);
  assert.equal(decide(raw, [first.vm, second.winner.vm]).winner, null);
  assert.throws(() => decide(raw, ["unowned"]));
  assert.throws(() => decide(raw, [first.vm, first.vm]));
});
