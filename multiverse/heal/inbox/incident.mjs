import { supervise, digest } from "./supervisor.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const first = { id: "a", value: "invoice.created" },
  second = { id: "b", value: "invoice.sent" },
  third = { id: "c", value: "invoice.paid" };
export const config = {
  commands: ["index", "journal"].map((name) => ({
    name,
    argv: ["{node}", "inbox.mjs", name],
  })),
  checks: [{ path: "/events/a", status: 200, json: first }],
};
async function call(svc, status, event) {
  const r = await fetch("http://127.0.0.1:" + svc.port + "/events", {
    method: event ? "POST" : "GET",
    body: event ? JSON.stringify(event) : undefined,
    headers: { connection: "close" },
    signal: AbortSignal.timeout(3000),
  });
  assert.equal(r.status, status);
  return r.json();
}
export async function incident(dir) {
  writeFileSync("events.log", "", { flag: "wx" });
  writeFileSync("index.json", "[]", { flag: "wx" });
  const svc = await supervise(config, dir);
  await call(svc, 201, first);
  await call(svc, 201, second);
  assert((await svc.health()).ok);
  writeFileSync("index.json", '[{"id":"a"');
  const failure = await svc.health();
  assert.equal(failure.status, 503);
  return { svc, failure };
}
export function fingerprint() {
  return digest(readFileSync("events.log", "utf8"));
}
export async function audit(svc) {
  const rows = await call(svc, 200);
  assert.deepEqual(rows, [first, second]);
  return digest(rows);
}
export async function invariant() {
  assert.equal(readFileSync("events.log", "utf8").trim().split("\n").length, 2);
  assert.equal(readFileSync("index.json", "utf8"), '[{"id":"a"');
}
export async function durability(svc) {
  const original = await audit(svc);
  const old = readFileSync("events.log", "utf8");
  assert.deepEqual(await call(svc, 200, first), { duplicate: true });
  await call(svc, 409, { ...first, value: "conflict" });
  assert.equal(readFileSync("events.log", "utf8"), old);
  await call(svc, 201, third);
  assert(readFileSync("events.log", "utf8").startsWith(old));
  const rebuilt = JSON.parse(readFileSync("index.json"));
  assert.deepEqual(rebuilt, [first, second, third]);
  assert(await svc.repair([0]));
  assert.deepEqual(await call(svc, 200), rebuilt);
  return {
    original,
    after: digest(rebuilt),
    count: 3,
    deduplicated: true,
    rebuilt: true,
  };
}
