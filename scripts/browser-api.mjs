import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const base = "http://127.0.0.1:" + (process.env.PORT || 4317) + "/api/";
async function start() {
  return (await fetch(base + "status")).headers.get("set-cookie").split(";")[0];
}
const cookie = await start(),
  other = await start();
const key = randomUUID();
const post = (url, obj, c = cookie, k = key) =>
  fetch(base + url, {
    method: "POST",
    body: JSON.stringify(obj),
    headers: {
      cookie: c,
      "content-type": "application/json",
      "x-forkline": "1",
      "idempotency-key": k,
    },
  });
const payload = { kind: "challenge", platform: "local" };
assert.equal((await fetch(base + "runs")).status, 401);
assert.equal(
  (
    await fetch(base + "runs", {
      headers: { cookie, origin: "https://example.invalid" },
    })
  ).status,
  403,
);
assert.equal(
  (await post("runs", { ...payload, edit: { index: 4, delta: 6 } })).status,
  422,
);
const r = await post("runs", payload);
assert.equal(r.status, 202);
const { id } = await r.json(),
  path = "runs/" + id;
assert.equal((await (await post("runs", payload)).json()).id, id);
assert.equal(
  (await fetch(base + path, { headers: { cookie: other } })).status,
  404,
);
assert.equal((await post(path + "/cancel", {}, other)).status, 404);
for (let i = 0; i < 2; i++)
  assert.equal((await post(path + "/cancel", {})).status, 200);
for (let i = 0; i < 60; i++) {
  const status = await (
    await fetch(base + path, { headers: { cookie } })
  ).json();
  if (status.state === "cancelled") {
    console.log("PASS access control, idempotency and double cancellation");
    break;
  }
  assert(i < 59);
  await new Promise((done) => setTimeout(done, 100));
}
