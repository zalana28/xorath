import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
const [phase] = process.argv.slice(2);
const hit = async (id, cents, percent, want) => {
  const r = await fetch("http://127.0.0.1:18641/quotes", {
    method: "POST",
    body: JSON.stringify({ id, cents, percent }),
    signal: AbortSignal.timeout(45000),
  });
  const result = await r.json();
  appendFileSync(
    "resilience.jsonl",
    JSON.stringify({ phase, id, cents, percent, status: r.status, ...result }) +
      "\n",
  );
  assert.equal(r.status, want);
  if (want === 200)
    assert.deepEqual(
      [result.row.id, result.row.result],
      [id, Math.floor((cents * (100 - percent) + 50) / 100)],
    );
  return result;
};
if (phase === "parallel") {
  const calls = Array.from({ length: 10 }, (_, i) =>
    hit("race-" + (i % 5), 10000 + (i % 5), i % 5, 200),
  );
  const results = await Promise.all(calls);
  assert.equal(new Set(results.map((r) => r.row.seq)).size, 5);
  assert.equal(Math.max(...results.map((r) => r.count)), 11);
  await hit("race-1", 99, 1, 409);
  await hit("negative", -5, 5, 400);
} else if (phase === "offline") {
  const r = await hit("pending", 115, 12, 503);
  assert.equal(r.servedBy, null);
  assert(!r.row);
} else if (phase === "resume") {
  const r = await hit("pending", 115, 12, 200);
  assert.equal(r.count, 12);
  assert.equal(r.row.seq, 12);
  assert(
    r.replicas.every((h) => h.digest && h.digest === r.replicas[0].digest),
  );
} else throw Error("Unknown phase");
console.log("PASS", phase);
