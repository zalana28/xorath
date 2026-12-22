import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { compile, checkPart } from "./policy.mjs";
export async function plans(folder) {
  const patch = JSON.parse(readFileSync(folder + "/patch.json"));
  const { fee, total, sql } = compile(patch.expressions);
  assert.deepEqual(
    { fee, total, sql },
    { fee: patch.fee, total: patch.total, sql: patch.sql },
  );
  for (const [i, expr] of patch.expressions.entries()) await checkPart(i, expr);
  const old = {
    fee: readFileSync("rollback-fee.mjs", "utf8"),
    total: readFileSync("rollback-total.mjs", "utf8"),
  };
  return [
    { name: "restart", restart: true },
    { name: "rollback", restart: true, code: old },
    { name: "code", restart: true, code: { fee, total } },
    { name: "reconcile", sql },
    { name: "joint", restart: true, code: { fee, total }, sql },
    { name: "repeat", restart: true, code: { fee, total }, sql },
  ];
}
export function explain(r, expected) {
  const reasons = [];
  if (r.after.integrity !== "ok") reasons.push("SQLite integrity failed");
  if (r.after.wrong) reasons.push(r.after.wrong + " incorrect stored payments");
  if (r.after.digest !== expected)
    reasons.push("Ledger differs from independent replay");
  if (r.failed) reasons.push(r.failed + " of 50 new payments mispriced");
  return reasons;
}
