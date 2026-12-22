import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execute, hash, orders, train, labels } from "./models.mjs";

// Reconstruct the exact state before an order, then run the remaining queue locally.
export async function change(p, dir, id, record, quantity) {
  const branch = p.results.find((r) => r.id === id);
  assert(branch, "Unknown branch");
  assert(
    Number.isInteger(record) && record > p.checkpoint && record <= 1000,
    "Select an order after the checkpoint",
  );
  assert(
    Number.isSafeInteger(quantity) && quantity > 0 && quantity <= 1000000,
    "Use a positive quantity up to one million",
  );
  const source = readFileSync(dir + "/repair.mjs", "utf8");
  assert.equal(hash(source), p.recovery.code, "Repair digest mismatch");
  assert.equal(source, train()[p.champion], "Unknown repair");
  const { accept } = await import(
    "data:text/javascript," + encodeURIComponent(source)
  );
  const input = orders(branch.scenario),
    start = record - 1;
  const original = input[start];
  input[start] = quantity;
  const before = branch.trace[start - 1][0];
  const trace = execute(input, start, before, accept);
  const expected = execute(input, start, before, (stock, q) => q <= stock);
  assert.deepEqual(trace, expected);
  return {
    execution: "local replay from recorded state",
    agent: labels[p.champion],
    record,
    before,
    original,
    quantity,
    observed: branch.trace[start],
    alternative: trace[0],
    finalStock: trace.at(-1)[0],
    changed: trace.filter(
      ([a, b], i) =>
        a !== branch.trace[start + i][0] || b !== branch.trace[start + i][1],
    ).length,
  };
}
