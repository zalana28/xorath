import { readFileSync } from "node:fs";
import { compile, jobs } from "../immortal/policy.mjs";
import assert from "node:assert/strict";

export function prompt(observed, i, v) {
  const { unit, mode } = observed.terms;
  const [name, args] = jobs[i % 2];
  const wording = {
    ceil: "every started block, rounding UP",
    floor: "each complete block, rounding DOWN",
    round: "the nearest block, rounding to the nearest integer with ties UP",
  }[mode];
  const contract =
    i % 2
      ? "The total is the original amount plus the fee minus the rebate."
      : "Charge one cent for " +
        wording +
        ". A block is " +
        unit +
        " cents. Divide the amount by the block size before rounding.";
  const format =
    i < 2
      ? "Return exactly one JavaScript statement: return EXPRESSION; Use Math.ceil, Math.round or Math.floor as appropriate."
      : "Write a SQLite arithmetic expression to recompute " +
        name +
        ". Only the expression, no assignments or query. Use CEIL, ROUND or FLOOR as appropriate.";
  return [
    "Fix this deployed code:",
    observed.code[name],
    contract,
    "Observed incorrect [id,amount,rebate,fee,total] samples: " +
      JSON.stringify(observed.failures),
    format,
    "Allowed input variables: " + args + ".",
    [
      "Be concise.",
      "Check boundary cases. Preserve fractional values until rounding.",
      "Use explicit floating-point division for fractions. Avoid unnecessary rounding.",
    ][v],
  ].join("\n");
}
function lower(expr) {
  // The same bounded JS expression, emitted using SQLite numeric division.
  const text = expr
    .replace(/Math\.(ceil|floor|round)/g, (_, f) => f.toUpperCase())
    .replace(/\//g, " * 1.0 / ");
  return text;
}
export function candidates(sets) {
  const prior = JSON.parse(
    readFileSync(
      new URL("../immortal/evidence/a/model/patch.json", import.meta.url),
    ),
  ).proposals[1];
  assert.equal(sets.length, 3);
  const native = sets.map((s, i) => ({
    name: ["First prediction", "Boundary prompt", "Precision prompt"][i],
    ...compile(s),
  }));
  const derived = sets
    .slice(0, 2)
    .map(([a, b], i) => ({
      name: ["First + compiler", "Boundary + compiler"][i],
      ...compile([a, b, lower(a), lower(b)]),
    }));
  return [
    { name: "Restart" },
    { name: "Frozen Qwen B", ...compile(prior.expressions) },
    ...native,
    ...derived,
  ];
}
