import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { moduleText, statement, checkPart, compile } from "./policy.mjs";
import { plans, explain } from "./plans.mjs";
import { journal, traffic } from "./journal.mjs";
import { input, oracle, BASE, MORE } from "./data.mjs";
const tmp = (t) => {
  const dir = mkdtempSync(join(tmpdir(), "phx-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
test("applies both model edits and SQL statements to independent examples", async () => {
  const all = await plans("evidence/model");
  assert.equal(all.length, 6);
  assert.notEqual(all[4].code.fee, readFileSync("broken/fee.mjs", "utf8"));
  assert.notEqual(all[4].code.total, readFileSync("broken/total.mjs", "utf8"));
});
test("rejects model statements outside the repair grammar", () => {
  for (const v of [
    "process.exit(1)",
    "fee = 0",
    "amount;return 0",
    'import("fs")',
    "new Date()",
    "amount //",
    "Math.max(amount,1)",
    "Math[0]",
    "async () => 1",
    "amount ** 2",
    "amount + fee",
    "NaN",
  ])
    assert.throws(() => moduleText(0, v));
});
test("rejects unrelated columns, comments, subqueries, DDL and external access", () => {
  for (const v of [
    "1;DROP TABLE payments",
    "(SELECT amount FROM payments)",
    "amount--",
    "total",
    "random()",
    "load_extension(1)",
    "fee",
    "amount/* */",
  ])
    assert.throws(() => statement(0, v));
});
test("rejects integer truncation and incorrect rounding", async () => {
  await assert.rejects(checkPart(2, "CEIL(amount / 100)"));
  await assert.rejects(checkPart(0, "Math.floor(amount / 100)"));
  await assert.rejects(checkPart(1, "amount - fee - rebate"));
});
test("rejects a substituted migration before executing it", async (t) => {
  const dir = tmp(t),
    p = JSON.parse(readFileSync("evidence/model/patch.json"));
  p.sql[1] = "DELETE FROM payments";
  writeFileSync(join(dir, "patch.json"), JSON.stringify(p));
  await assert.rejects(plans(dir));
  assert.throws(() => compile([]));
});
test("conflicting ID rolls back its entire batch on disk", (t) => {
  const path = join(tmp(t), "q.sqlite");
  const j = journal(path),
    row = input(BASE + 1, 19);
  try {
    assert.equal(j.accept([row]), 1);
    assert.equal(j.accept([row]), 0);
    assert.throws(() =>
      j.accept([input(BASE + 2, 19), [row[0], row[1] + 1, row[2]]]),
    );
  } finally {
    j.close();
  }
  const again = journal(path);
  try {
    assert.deepEqual(again.rows(), [row]);
  } finally {
    again.close();
  }
});
test("validates ID, money bounds, and batch size", () => {
  const j = journal(":memory:");
  try {
    for (const batch of [
      [],
      [[999, 3, 0]],
      [[BASE + 1, -11, 0]],
      [[BASE + 1, 7, 8]],
      [[BASE + 1, 10.9, 0]],
      Array(201).fill(input(BASE + 1, 5)),
    ])
      assert.throws(() => j.accept(batch));
    assert.deepEqual(j.rows(), []);
  } finally {
    j.close();
  }
});
test("durable HTTP queue persists all 10k transactions across reopen", async (t) => {
  const report = await traffic(join(tmp(t), "http.sqlite"), 3);
  assert.equal(report.receipt.status, 202);
  assert.equal(report.receipt.accepted, MORE);
  assert.equal(report.receipt.timings.length, 100);
});
test("explains each failed safety gate independently", () => {
  const r = {
    after: { digest: "bad", wrong: 1000, integrity: "failed" },
    failed: 50,
  };
  assert.equal(explain(r, "good").length, 4);
  r.after = { digest: "good", wrong: 0, integrity: "ok" };
  assert.deepEqual(explain(r, "good"), ["50 of 50 new payments mispriced"]);
  r.failed = 0;
  assert.deepEqual(explain(r, "good"), []);
});
test("full ledger hash depends on every payment and the incident seed", () => {
  assert.notEqual(oracle(7, BASE + MORE), oracle(7, BASE + MORE - 1));
  assert.notEqual(oracle(8, BASE), oracle(9, BASE));
});
