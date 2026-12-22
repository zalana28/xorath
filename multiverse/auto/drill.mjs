import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
const [phase, log = "drill.jsonl"] = process.argv.slice(2);
const blue = "forkline-ai-blue",
  green = "forkline-ai-green";
async function hit(id, percent = 90, want = 200) {
  const start = performance.now();
  const r = await fetch(
    "http://127.0.0.1:18641/" + (id ? "quotes" : "status"),
    id
      ? { method: "POST", body: JSON.stringify({ id, cents: 5, percent }) }
      : {},
  );
  const data = await r.json();
  appendFileSync(
    log,
    JSON.stringify({
      phase,
      id,
      percent,
      status: r.status,
      ms: performance.now() - start,
      at: new Date(),
      ...data,
    }) + "\n",
  );
  assert.equal(r.status, want, JSON.stringify(data));
  if (id && want === 200) assert.equal(data.row.result, 1);
  return data;
}
function both(data, count) {
  assert.equal(data.count, count);
  assert.equal(data.servedBy, blue);
  assert.equal(data.replicas[0].digest, data.replicas[1].digest);
  for (const r of data.replicas) {
    assert.equal(r.count, count);
    assert(!r.error);
  }
}
if (phase === "healthy") {
  both(await hit(), 0);
  both(await hit("first"), 1);
  await hit("first", 20, 409);
} else if (phase === "outage") {
  for (const id of ["first", "second", "third", "second"]) {
    const r = await hit(id);
    assert.equal(r.servedBy, green);
    assert(r.replicas[0].error);
  }
} else if (phase === "rejoin") {
  const r = await hit();
  both(r, 3);
  assert.equal(r.replicas[0].replayed, 2);
  both(await hit("third"), 3);
  both(await hit("fourth"), 4);
} else if (phase === "reverse") {
  const r = await hit("fourth");
  assert.equal(r.servedBy, blue);
  assert(r.replicas[1].error);
  assert.equal(r.count, 4);
} else if (phase === "final") both(await hit(), 4);
else throw Error("Unknown phase");
console.log("PASS", phase);
