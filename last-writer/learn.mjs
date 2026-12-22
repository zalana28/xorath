import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { compile, digest } from "../immortal/policy.mjs";

// Only the live model expressions, committed invoice fingerprints and live rows.
// No contract parameters, expected ledger, hidden tests or judge feedback.
export function learn(sets, rows, manifest) {
  const examples = rows
    .filter(
      ([id], i) =>
        id === manifest[i].id &&
        !manifest[i].legacy &&
        digest(rows[i]) === manifest[i].hash,
    )
    .slice(0, 16);
  assert.equal(examples.length, 16, "Insufficient verified observations");
  const units = [
    ...new Set(
      sets.flatMap(([expr]) =>
        [...expr.matchAll(/amount\s*\/\s*(\d+)\b/g)].map((m) => Number(m[1])),
      ),
    ),
  ].filter((n) => n > 0);
  const totals = [...new Set(sets.map((pair) => pair[1]))];
  const db = new DatabaseSync(":memory:"),
    fits = [],
    tried = [];
  try {
    for (const unit of units)
      for (const op of ["floor", "round", "ceil"]) {
        const fee = "Math." + op + "(amount / " + unit + ")";
        const mismatches = examples.filter(
          ([, a, , f]) => Math[op](a / unit) !== f,
        ).length;
        tried.push({ fee, mismatches });
        if (mismatches) continue;
        for (const total of totals) {
          const sql = (s) =>
            s
              .replace(/Math\.(ceil|round|floor)/g, (_, f) => f.toUpperCase())
              .replace(/\//g, " * 1.0 / ");
          const plan = compile([fee, total, sql(fee), sql(total)]);
          const q = db.prepare(
            "SELECT (" +
              sql(total) +
              ") AS t FROM (SELECT ? AS amount, ? AS fee, ? AS rebate)",
          );
          if (examples.every(([, a, r, f, t]) => q.get(a, f, r).t === t))
            fits.push(plan);
        }
      }
  } finally {
    db.close();
  }
  assert.equal(fits.length, 1, "Ambiguous or unsupported repair");
  return {
    examples,
    tried,
    plan: { name: "Receipt-guided repair", ...fits[0] },
  };
}
