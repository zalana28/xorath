import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
const [phase] = process.argv.slice(2);
async function send(id, role, count) {
  const start = performance.now();
  const res = await fetch(
    "http://127.0.0.1:18641/" + (id ? "quotes" : "status"),
    {
      method: id ? "POST" : "GET",
      body: id ? JSON.stringify({ id, cents: 5, percent: 90 }) : undefined,
      signal: AbortSignal.timeout(12000),
    },
  );
  const body = await res.json();
  const entry = {
    phase,
    at: new Date(),
    ms: performance.now() - start,
    id,
    status: res.status,
    ...body,
  };
  appendFileSync("extra.jsonl", JSON.stringify(entry) + "\n");
  console.log(phase, id, entry.status, body.servedBy, entry.ms.toFixed(0));
  assert.equal(res.status, 200);
  assert.equal(body.servedBy, "forkline-ai-" + role);
  assert.equal(body.count, count);
  if (id) {
    assert.equal(body.row.id, id);
    assert.equal(body.row.result, 1);
  }
  return body;
}
if (phase === "down") {
  for (const [id, count] of [
    ["fourth", 4],
    ["fifth", 5],
    ["sixth", 6],
    ["fifth", 6],
  ]) {
    const r = await send(id, "green", count);
    assert(r.replicas[0].error);
  }
} else if (phase === "back") {
  const r = await send(null, "blue", 6);
  assert.equal(r.replicas[0].replayed, 2);
  assert.equal(r.replicas[0].digest, r.replicas[1].digest);
  await send("sixth", "blue", 6);
} else throw Error("Invalid phase");
