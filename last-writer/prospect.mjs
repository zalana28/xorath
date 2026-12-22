import { randomInt } from "node:crypto";
import { candidates } from "./plans.mjs";
import { learn } from "./learn.mjs";
import assert from "node:assert/strict";
const ranges = [
  [27, 39, "round"],
  [51, 62, "floor"],
  [68, 95, "ceil"],
];
export function policy(i, unit) {
  const [low, high, mode] = ranges[i];
  assert(Number.isInteger(unit / 2) && unit / 2 >= low && unit / 2 < high);
  return { id: i + 7, name: "Prospective " + (i + 1), unit, mode };
}
export function drawPolicies() {
  return ranges.map(([min, max], i) => policy(i, 2 * randomInt(min, max)));
}
export function compare(sets, records, manifest) {
  const pool = candidates(sets);
  const fit = learn(sets, records, manifest);
  return { fit, plans: [pool[1], pool[2], pool[6], fit.plan] };
}
