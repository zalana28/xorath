import { price } from "./repair.mjs";
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
const hash = (s) => createHash("sha256").update(s).digest("hex");
const release = hash(readFileSync("repair.mjs"));
const db = new DatabaseSync("coordinator.sqlite");
db.exec(
  "PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS orders(seq INTEGER PRIMARY KEY, id TEXT UNIQUE, cents INTEGER, percent INTEGER, result INTEGER)",
);
const rows = () =>
  db
    .prepare("SELECT seq,id,cents,percent,result FROM orders ORDER BY seq")
    .all();
const hosts = process.argv.slice(2).map((s) => {
  const [host, port] = s.split(":");
  return { host, port };
});
if (hosts.length !== 2 || hosts[0].host === hosts[1].host)
  throw Error("Two distinct host:port targets required");
async function sync(target, log) {
  const ask = async (path, batch) => {
    const r = await fetch("http://127.0.0.1:" + target.port + path, {
      method: batch ? "POST" : "GET",
      body: batch ? JSON.stringify(batch) : undefined,
      signal: AbortSignal.timeout(2200),
    });
    if (!r.ok) throw Error("Replica unavailable");
    const h = await r.json();
    if (
      h.source !== release ||
      h.host !== target.host ||
      h.canary !== 1 ||
      !Number.isInteger(h.count) ||
      h.count < 0 ||
      h.count > log.length ||
      hash(JSON.stringify(log.slice(0, h.count))) !== h.digest
    )
      throw Error("Quarantined");
    return h;
  };
  try {
    let status = await ask("/health");
    const previous = status.count;
    while (status.count < log.length) {
      const next = await ask(
        "/append",
        log.slice(status.count, status.count + 100),
      );
      if (next.count <= status.count) throw Error("No progress");
      status = next;
    }
    return { ...status, replayed: status.count - previous };
  } catch (e) {
    return { host: target.host, error: e.message };
  }
}
let queue = Promise.resolve();
async function handle(req, res) {
  const send = (status, obj) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  let row;
  if (req.method === "POST" && req.url === "/quotes") {
    let body = "";
    for await (const b of req) {
      body += b;
      if (body.length > 1024) return send(413, {});
    }
    const { id, cents, percent } = JSON.parse(body);
    if (
      typeof id !== "string" ||
      !/^[-a-z0-9]{1,48}$/.test(id) ||
      !Number.isInteger(cents) ||
      cents < 0 ||
      cents > 1e7 ||
      !Number.isInteger(percent) ||
      percent < 0 ||
      percent > 100
    )
      return send(400, {});
    const prior = db.prepare("SELECT * FROM orders WHERE id=?").get(id);
    if (prior && (prior.cents !== cents || prior.percent !== percent))
      return send(409, { error: "Idempotency conflict" });
    if (!prior)
      db.prepare(
        "INSERT INTO orders(id,cents,percent,result) VALUES (?,?,?,?)",
      ).run(id, cents, percent, price(cents, percent));
    row = db.prepare("SELECT * FROM orders WHERE id=?").get(id);
  } else if (req.url !== "/status" || req.method !== "GET")
    return send(404, {});
  const log = rows();
  const refresh = async (h) => {
    const result = await sync(h, log);
    h.retryAt = result.error ? performance.now() + 15000 : 0;
    return result;
  };
  const replicas = await Promise.all(
    hosts.map((h) =>
      row && h.retryAt > performance.now()
        ? { host: h.host, error: "retry deferred" }
        : refresh(h),
    ),
  );
  if (replicas.every((r) => r.error)) {
    for (const [i, r] of replicas.entries())
      if (r.error === "retry deferred") replicas[i] = await refresh(hosts[i]);
  }
  let active;
  for (const [i, h] of replicas.entries()) {
    if (h.error) continue;
    if (row) {
      try {
        const r = await fetch("http://127.0.0.1:" + hosts[i].port + "/read", {
          method: "POST",
          body: row.id,
          signal: AbortSignal.timeout(4500),
        });
        const observed = await r.json();
        if (!r.ok || JSON.stringify(row) !== JSON.stringify(observed))
          throw Error();
        row = observed;
      } catch {
        h.error = "read unavailable";
        continue;
      }
    }
    active = h;
    break;
  }
  send(active ? 200 : 503, {
    servedBy: active?.host ?? null,
    replicas,
    count: log.length,
    row: active ? row : undefined,
  });
}
createServer((req, res) => {
  queue = queue
    .then(() => handle(req, res))
    .catch(() => res.writeHead(400).end("{}"));
}).listen(18641, "127.0.0.1");
