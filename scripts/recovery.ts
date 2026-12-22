import { spawn, type ChildProcess } from "node:child_process";
import { connect } from "virtax";
import { once } from "node:events";
import { db } from "../src/db.ts";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
assert.equal(process.env.FORKLINE_LAB, "isolated");
const c = await connect();
const port = "4339",
  base = "http://127.0.0.1:" + port + "/api/";
const log = (what: string, info: any = {}) =>
  console.log(JSON.stringify({ at: new Date().toISOString(), what, ...info }));
let child: ChildProcess;
async function until<T>(fn: () => Promise<T>) {
  const end = Date.now() + 135000;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await wait(200);
  }
  throw Error("Observation timeout");
}
async function launch(opts: Record<string, string | undefined> = {}) {
  child = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], {
    env: { ...process.env, PORT: port, ...opts },
    stdio: ["ignore", "ignore", "inherit"],
  });
  await until(async () => {
    assert.equal(child.exitCode, null);
    return fetch(base + "status")
      .then((r) => r.ok)
      .catch(() => false);
  });
}
async function stop(crash = false) {
  if (child?.exitCode === null && child.signalCode === null) {
    const exit = once(child, "exit");
    child.kill(crash ? "SIGKILL" : "SIGTERM");
    await exit;
  }
}
const cookie = async () =>
  (await fetch(base + "status")).headers.get("set-cookie")!.split(";")[0];
const request = (path: string, token: string, body?: any) =>
  fetch(base + path, {
    headers: {
      cookie: token,
      "x-forkline": "1",
      "content-type": "application/json",
      "idempotency-key": randomUUID(),
    },
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
  });
const payload = { kind: "challenge", platform: "virtax" };
const count = async (id?: string) => {
  const q = id ? { labels: { forkline: "fl-" + id } } : {};
  return Promise.all(
    [c.machine, c.disk, c.point, c.network].map(
      async (api) => (await api.list(q)).length,
    ),
  );
};
try {
  const initial = await count();
  for (const opts of [
    { VIRTAX_MAX_CENTS_PER_HOUR: "" },
    { VIRTAX_RUN_CAP_CENTS: "1" },
  ]) {
    await launch(opts);
    const response = await request("runs", await cookie(), payload);
    assert.equal(response.status, 409);
    log("Preflight refused", {
      condition: Object.keys(opts)[0],
      reason: (await response.json()).error,
    });
    await stop();
  }
  assert.deepEqual(await count(), initial);
  log("T15", { unchanged: initial });
  await launch();
  const owner = await cookie(),
    guest = await cookie();
  for (const edit of [
    { index: 500002, delta: 0 },
    [
      { index: 500002, delta: 1 },
      { index: 500007, delta: 1 },
    ],
  ]) {
    assert.equal(
      (await request("runs", owner, { ...payload, edit })).status,
      422,
    );
  }
  assert.equal(
    (await request("runs", guest, { ...payload, project: "foreign" })).status,
    422,
  );
  assert.deepEqual(await count(), initial);
  const begin = async () => {
    const r = await request("runs", owner, payload);
    assert.equal(r.status, 202);
    const { id } = await r.json();
    await until(async () => {
      const data = await (await request("runs/" + id, owner)).json();
      if (data.state === "failed") throw Error("Cloud attempt failed " + id);
      return data.events.some((e: any) => e.what === "Fork ready");
    });
    return id;
  };
  const a = await begin();
  const read = await request("runs/" + a, guest);
  const deny = await request("runs/" + a + "/cancel", guest, {});
  assert.equal(read.status, 404);
  assert.equal(deny.status, 404);
  assert.deepEqual(await (await request("runs", guest)).json(), []);
  log("T08", {
    scope: "application session",
    id: a,
    read: read.status,
    cancel: deny.status,
    projectInjection: 422,
    invalidEdits: [422, 422],
  });
  for (let k = 0; k < 2; k++)
    assert.equal(
      (await request("runs/" + a + "/cancel", owner, {})).status,
      200,
    );
  await until(
    async () =>
      (await (await request("runs/" + a, owner)).json()).state === "cancelled",
  );
  assert.deepEqual(await count(a), [0, 0, 0, 0]);
  await stop();
  await launch();
  assert.equal(
    (await (await request("runs/" + a, owner)).json()).state,
    "cancelled",
  );
  log("Double cancellation", { id: a, afterRestart: await count(a) });
  const b = await begin();
  await stop(true);
  const stranded = await count(b);
  log("Abrupt exit", { id: b, stranded });
  assert(stranded.some((n) => n > 0));
  await launch();
  const result = await (await request("runs/" + b, owner)).json();
  assert.equal(result.state, "failed");
  const after = await count(b);
  assert.deepEqual(after, [0, 0, 0, 0]);
  assert.equal(
    (
      await db.query(
        "SELECT 1 FROM fl_audit WHERE id=$1 AND action='Recovered empty scope'",
        [b],
      )
    ).rowCount,
    1,
  );
  const ledger = (
    await db.query(
      "SELECT id,cost,settled FROM fl_allocations WHERE id=ANY($1::uuid[]) ORDER BY id",
      [[a, b]],
    )
  ).rows;
  assert(ledger.length === 2 && ledger.every((x) => x.cost === x.settled));
  log("T09", { id: b, afterRestart: after, ledger });
  await stop();
  const snapshot = async () => ({
    inventory: await count(),
    ledger: (
      await db.query(
        "SELECT spent, held, blocked, cap FROM fl_budget WHERE account='virtax'",
      )
    ).rows[0],
    jobs: (
      await db.query(
        "SELECT count(*)::int AS n FROM fl_runs WHERE platform='virtax'",
      )
    ).rows[0].n,
    allocations: (
      await db.query(
        "SELECT count(*)::int AS n FROM fl_allocations WHERE account='virtax'",
      )
    ).rows[0].n,
  });
  const before = await snapshot();
  const cost = Math.ceil(Number(process.env.VIRTAX_MAX_CENTS_PER_HOUR) / 2);
  const cap = before.ledger.spent + Math.floor(cost / 2);
  assert(
    before.ledger.spent >= cost &&
      before.ledger.held === 0 &&
      !before.ledger.blocked,
  );
  assert(
    cap >= cost && cap <= before.ledger.cap && before.ledger.spent + cost > cap,
  );
  assert.deepEqual(before.inventory, [0, 0, 0, 0]);
  await launch({ VIRTAX_RUN_CAP_CENTS: String(cap) });
  const outsider = await cookie();
  const denied = await request("runs", outsider, {
    kind: "benchmark",
    platform: "virtax",
    limit: 42,
  });
  assert.equal(denied.status, 409);
  assert.equal((await denied.json()).error, "Insufficient cost reserve");
  const other = await request("runs", outsider, {
    ...payload,
    project: "outside",
  });
  assert.equal(other.status, 422);
  await stop();
  const final = await snapshot();
  assert.deepEqual(final, before);
  log("T08 remaining budget", {
    before,
    cap,
    cost,
    remaining: cap - before.ledger.spent,
    quota: denied.status,
    foreign: other.status,
    after: final,
  });
} finally {
  await stop();
  await c.close();
  await db.end();
}
