import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { supervise, digest } from "./supervisor.mjs";
const { examples, hidden } = JSON.parse(readFileSync("cases.json"));
const checks = (rows) =>
  rows.map(([args, value]) => ({
    path: "/" + encodeURIComponent(JSON.stringify(args)),
    status: 200,
    json: { value },
  }));
export const config = {
  startup: 15000,
  timeout: 5000,
  commands: ["original", "repair"].map((name) => ({
    name,
    argv: ["{node}", "server.mjs", name],
  })),
  checks: checks(examples),
  after: checks(hidden),
};
export function fingerprint() {
  return digest(
    ["original.mjs", "repair.mjs", "cases.json"].map((f) =>
      readFileSync(f, "utf8"),
    ),
  );
}
export async function incident(dir) {
  const svc = await supervise(config, dir);
  const failure = await svc.health();
  assert(!failure.ok && failure.reason === "content");
  return { svc, failure };
}
export async function invariant(svc) {
  assert(svc.port > 0);
  const event = svc.events.find(
    (e) => e.type === "rejected" || e.type === "rollback",
  );
  if (event?.name === "repair")
    throw Error("Replacement failed: " + JSON.stringify(event));
}
export async function audit(svc) {
  assert((await svc.health()).ok);
  return digest([...examples, ...hidden]);
}
export async function durability(svc, index) {
  const original = await audit(svc);
  assert(await svc.repair([index]));
  const after = await audit(svc);
  assert.equal(after, original);
  return { original, after, count: examples.length + hidden.length };
}
