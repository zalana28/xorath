import { supervise, digest } from "./supervisor.mjs";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
export const config = JSON.parse(
  readFileSync(new URL("notes.json", import.meta.url)),
);
export async function api(service, path, body) {
  const r = await fetch("http://127.0.0.1:" + service.port + path, {
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify({ text: body }) : undefined,
    headers: { connection: "close" },
    signal: AbortSignal.timeout(3000),
  });
  assert.equal(r.status, body ? 201 : 200);
  return r.json();
}
export async function incident(dir) {
  const svc = await supervise(config, dir);
  try {
    assert.deepEqual(await api(svc, "/notes", config.checks[1].json.text), {
      id: 1,
    });
    assert.deepEqual(await api(svc, "/notes", "persistent"), { id: 2 });
    assert.deepEqual(await api(svc, "/health"), { ok: true });
    const failure = await svc.health();
    assert.equal(failure.reason, "content");
    return { svc, failure };
  } catch (e) {
    await svc.close();
    throw e;
  }
}
export async function audit(svc) {
  const one = await api(svc, "/notes/1");
  const two = await api(svc, "/notes/2");
  assert.deepEqual(one, config.checks[1].json);
  assert.deepEqual(two, { text: "persistent" });
  assert.deepEqual(await api(svc, "/integrity"), { integrity: "ok" });
  return digest([one, two]);
}
export async function durability(svc, index = 2) {
  const original = await audit(svc);
  const newNote = "after recovery ✓";
  assert.deepEqual(await api(svc, "/notes", newNote), { id: 3 });
  assert(await svc.repair([index]));
  assert.equal(await audit(svc), original);
  assert.deepEqual(await api(svc, "/notes/3"), { text: newNote });
  return { original, after: digest(newNote), count: 3 };
}
export async function automatic(svc) {
  const controller = new AbortController();
  const watching = svc.watch(controller.signal);
  try {
    const start = performance.now();
    let requests = 0;
    while (svc.name === "legacy" && performance.now() - start < 20000) {
      assert.deepEqual(await api(svc, "/notes/2"), { text: "persistent" });
      requests++;
      await wait(35);
    }
    assert.equal(svc.name, "utf8");
    return { requests, ms: performance.now() - start };
  } finally {
    controller.abort();
    await watching;
  }
}

export function fingerprint() {
  return digest(readFileSync("notes.db").toString("base64"));
}
export async function invariant(svc) {
  assert.deepEqual(await api(svc, "/notes/2"), { text: "persistent" });
}
