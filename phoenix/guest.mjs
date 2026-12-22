import { fork } from "node:child_process";
import { networkInterfaces } from "node:os";
import { randomUUID, createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { createServer } from "node:http";
import assert from "node:assert/strict";
import { BASE } from "./data.mjs";
let worker,
  sequence = 0,
  mode = "empty",
  port,
  seed,
  machine,
  token;
const memory = randomUUID();
const pending = new Map();
const hash = (x) => createHash("sha256").update(x).digest("hex");
function start() {
  worker = fork("./ledger.mjs", [], {
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  worker.on("message", ({ id, error, reply }) => {
    const task = pending.get(id);
    pending.delete(id);
    if (error) task.reject(Error(error));
    else task.resolve(reply);
  });
  worker.on("exit", () => {
    for (const p of pending.values()) p.reject(Error("Ledger terminated"));
    pending.clear();
  });
}
async function restart() {
  const stopped = once(worker, "exit");
  worker.send({ op: "exit" });
  await stopped;
  start();
}
function call(op, extra = {}) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker.send({ op, id, ...extra });
  });
}
async function listen(s, host, n) {
  s.listen(n, host);
  await once(s, "listening");
}
function server(fn) {
  return createServer(async (req, res) => {
    try {
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 512000) throw Error("Too large");
      }
      const body = raw ? JSON.parse(raw) : {};
      const result = await fn(req, body);
      res
        .writeHead(200, {
          "Content-Type": "application/json",
          Connection: "close",
        })
        .end(JSON.stringify(result));
    } catch (e) {
      res
        .writeHead(409, { Connection: "close" })
        .end(JSON.stringify({ error: e.message.slice(0, 250) }));
    }
  });
}
async function expose() {
  const ip = Object.values(networkInterfaces())
    .flat()
    .find((i) => !i.internal && i.family === "IPv4")?.address;
  assert(ip && /^10\./.test(ip), "Missing private IPv4 interface");
  port = server(async (req, body) => {
    if (req.url === "/health" && req.method === "GET") return { machine, mode };
    assert(req.headers.authorization === "Bearer " + token && token);
    if (req.url === "/audit" && req.method === "GET")
      return { machine, mode, ...(await call("audit")) };
    assert(
      req.url === "/payments" &&
        req.method === "POST" &&
        mode === "active" &&
        body.machine === machine,
    );
    return { machine, inserted: await call("append", { rows: body.rows }) };
  });
  await listen(port, ip, 18401);
  return ip;
}
async function closeRoute() {
  if (port) {
    const stop = once(port, "close");
    port.close();
    await stop;
    port = null;
  }
}
async function control(req, m) {
  assert(req.url === "/control" && req.method === "POST");
  switch (m.op) {
    case "ping":
      return { mode };
    case "seed": {
      assert.equal(mode, "empty");
      seed = m.seed;
      machine = m.machine;
      token = m.token;
      start();
      assert.equal(await call("seed", { seed, schema: m.schema }), BASE);
      mode = "incident";
      return {
        commitment: hash(memory),
        ip: await expose(),
        metrics: await call("metrics"),
      };
    }
    case "hook": {
      if (m.moment === "before-capture") {
        assert.equal(mode, "fenced");
        const wal = await call("freeze");
        assert.equal(wal.busy, 0);
        return { mode, wal, metrics: await call("metrics") };
      }
      if (m.moment === "after-start-from-point") {
        assert.equal(mode, "fenced");
        mode = "branch";
      } else if (m.moment === "after-wake") {
        assert.equal(mode, "forensic");
        assert.equal(await call("lock"), 1);
      }
      return { mode, metrics: await call("metrics") };
    }
    case "fence":
      assert.equal(mode, "incident");
      await closeRoute();
      mode = "fenced";
      return { mode };
    case "trial": {
      assert.equal(mode, "branch");
      mode = "testing";
      machine = m.machine;
      const before = await call("audit"),
        prior = await call("metrics");
      if (m.code) {
        for (const key of ["fee", "total"])
          writeFileSync(key + ".mjs", m.code[key]);
      }
      if (m.restart) await restart();
      const changes = m.sql ? await call("repair", { edits: m.sql }) : [];
      const failed = await call("probe", { seed });
      const after = await call("audit"),
        metrics = await call("metrics");
      mode = "tested";
      return {
        memory,
        machine,
        modules: ["fee", "total"].map((f) => hash(readFileSync(f + ".mjs"))),
        before,
        after,
        prior,
        metrics,
        failed,
        changes,
      };
    }
    case "stage": {
      assert.equal(mode, "tested");
      const a = await call("audit");
      assert(
        !a.wrong &&
          a.integrity === "ok" &&
          a.digest === m.digest &&
          (await call("probe", { seed })) === 0,
      );
      token = m.token;
      mode = "staged";
      return { ip: await expose(), machine };
    }
    case "replay":
      assert.equal(mode, "staged");
      return { inserted: await call("append", { rows: m.rows }) };
    case "demote":
      assert.equal(mode, "active");
      mode = "staged";
      return { mode, machine };
    case "activate":
      assert.equal(mode, "staged");
      assert.equal((await call("audit")).digest, m.digest);
      mode = "active";
      return { machine, mode };
    case "forensic":
      assert.equal(mode, "fenced");
      assert.equal(await call("lock"), 1);
      mode = "forensic";
      return { mode, original: await call("audit") };
    case "inspect": {
      assert.equal(mode, "forensic");
      let blocked = false;
      try {
        await call("append", { rows: [[900000, 100, 1]] });
      } catch (e) {
        if (/readonly/i.test(e.message)) blocked = true;
        else throw e;
      }
      return { memory, mode, blocked, original: await call("audit") };
    }
    case "audit":
      return call("audit");
    default:
      throw Error("Unknown operation");
  }
}
await listen(server(control), "127.0.0.1", 18400);
