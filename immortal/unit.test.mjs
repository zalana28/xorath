import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as wait } from "node:timers/promises";
import { moduleText, compile, statement, schema, digest } from "./policy.mjs";
import {
  price,
  fixture,
  probes,
  diagnose,
  failures,
  elect,
  input,
  BASE,
} from "./contract.mjs";
import { lease, journal, gateway } from "./gateway.mjs";
for (const [i, expr] of [
  "process.exit()",
  "globalThis",
  "require(1)",
  "Math.random()",
  "Math.max(1,2)",
  "Math.ceil.call(amount)",
  'Math["ceil"](amount)',
  "amount, amount",
  "amount=0",
  "amount/0;",
  "amount++",
  "amount //",
  "amount?.x",
  "1e40",
  "-amount",
  "amount**2",
  "amount.constructor",
  "fee",
  "rebate",
  "Math.ceil(amount,0)",
].entries())
  test("JS policy rejects " + i, () =>
    assert.throws(() => moduleText(0, expr)),
  );
for (const [i, expr] of [
  "amount WHERE 1",
  "amount;",
  "amount--",
  "amount/*x*/",
  "amount,fee=0",
  "SELECT 1",
  "sqrt(amount)",
  "sum(amount)",
  "id",
  "rebate",
  "amount +",
  "ceil(1,2)",
  "amount) OR (amount",
  "amount UNION",
  "(amount,2)",
  "amount || amount",
  "amount = 1",
  "amount\n",
  "1.1.1",
  "randomblob(3)",
].entries())
  test("SQL policy rejects " + i, () =>
    assert.throws(() => statement(0, expr)),
  );
test("two argument ROUND allowed inside predicate", () =>
  assert.match(statement(1, "ROUND(amount+fee-rebate, 0)"), /WHERE id IN/));
for (let seed = 1; seed <= 30; seed++) {
  test("selective SQL protects mixed invoices #" + seed, () => {
    const f = fixture(seed);
    const db = new DatabaseSync(":memory:");
    try {
      db.exec(schema + "; CREATE TEMP TABLE damaged(id INTEGER PRIMARY KEY)");
      const ins = db.prepare("INSERT INTO payments VALUES (?,?,?,?,?)");
      const add = db.prepare("INSERT INTO damaged VALUES(?)");
      const expected = probes(seed).map(price);
      const d = diagnose(f.stored, f.released, expected, seed, [], []);
      f.stored.forEach((r) => ins.run(...r));
      d.ids.forEach((id) => add.run(id));
      const edits = [
        statement(0, "CEIL(amount / 100.0)"),
        statement(1, "ROUND(amount+fee-rebate, 0)"),
      ];
      assert.deepEqual(
        edits.map((s) => db.prepare(s).run().changes),
        d.fields,
      );
      assert.deepEqual(
        edits.map((s) => db.prepare(s).run().changes),
        [0, 0],
      );
      const query = db.prepare("SELECT * FROM payments ORDER BY id");
      query.setReturnArrays(true);
      assert.deepEqual(query.all(), f.released);
    } finally {
      db.close();
    }
  });
  test("detect one bad future payment #" + seed, () => {
    const samples = probes(seed).map(price);
    samples[seed][4]++;
    assert.equal(failures(samples, seed), 1);
  });
  test("duplicate, conflict and invalid request #" + seed, () => {
    const q = journal(":memory:");
    try {
      const r = input(BASE + seed, seed);
      assert.equal(q.accept(r), 1);
      assert.equal(q.accept(r), 0);
      assert.throws(() => q.accept([r[0], r[1] + 1, r[2]]));
      assert.throws(() => q.accept([BASE + seed, -1, 1]));
      assert.deepEqual(q.rows(), [r]);
    } finally {
      q.close();
    }
  });
}
test("no election when every candidate fails", () =>
  assert.equal(elect([{ reasons: ["stale"] }]), null));
test("rank successful candidates by writes, edits, then elapsed time", () => {
  const a = { changes: [2], edits: 4, finishedMs: 3, reasons: [] };
  const b = { ...a, edits: 2, finishedMs: 7 };
  assert.equal(elect([a, b, { ...a, changes: [0], reasons: ["failed"] }]), b);
});
test("gateway persists acknowledgements, rejects competing lease", async () => {
  const dir = mkdtempSync(tmpdir() + "/immortal-");
  try {
    const release = lease(dir + "/lease");
    assert.throws(() => lease(dir + "/lease"), /locked/);
    release();
    lease(dir + "/lease")();
    const g = await gateway(dir + "/queue", 7);
    let r;
    try {
      const denial = await fetch(g.endpoint, { method: "POST", body: "[]" });
      assert.equal(denial.status, 403);
      await wait(180);
      r = await g.finish();
    } finally {
      await g.close();
    }
    const archived = journal(dir + "/queue");
    try {
      assert.equal(archived.rows().length, r.accepted);
    } finally {
      archived.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
