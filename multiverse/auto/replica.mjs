import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { price } from "./repair.mjs";
import { hostname } from "node:os";
const db = new DatabaseSync("orders.sqlite");
db.exec(
  "PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS orders(seq INTEGER PRIMARY KEY, id TEXT UNIQUE, cents INTEGER, percent INTEGER, result INTEGER)",
);
const hash = (s) => createHash("sha256").update(s).digest("hex");
const source = hash(readFileSync("repair.mjs"));
const rows = () =>
  db
    .prepare("SELECT seq,id,cents,percent,result FROM orders ORDER BY seq")
    .all();
const health = () => ({
  host: hostname(),
  source,
  count: rows().length,
  digest: hash(JSON.stringify(rows())),
  canary: price(5, 90),
});
createServer(async (req, res) => {
  const send = (status, data) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(data));
  };
  try {
    if (req.method === "GET" && req.url === "/health")
      return send(200, health());
    if (req.method === "POST" && req.url === "/read") {
      let id = "";
      for await (const b of req) {
        id += b;
        if (id.length > 48) return send(413, {});
      }
      const found = db.prepare("SELECT * FROM orders WHERE id=?").get(id);
      return send(found ? 200 : 404, found ?? {});
    }
    if (req.method === "POST" && req.url === "/append") {
      let body = "";
      for await (const b of req) {
        body += b;
        if (body.length > 65536) return send(413, {});
      }
      const batch = JSON.parse(body);
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const item of batch) {
          const { seq, id, cents, percent } = item;
          const result = price(cents, percent);
          const prior = db.prepare("SELECT * FROM orders WHERE seq=?").get(seq);
          if (prior) {
            if (
              prior.id !== id ||
              prior.result !== result ||
              prior.cents !== cents ||
              prior.percent !== percent
            )
              throw Error("Conflict");
            continue;
          }
          if (
            seq !==
              db.prepare("SELECT COUNT(*) AS n FROM orders").get().n + 1 ||
            result !== item.result
          )
            throw Error("Mismatch");
          db.prepare("INSERT INTO orders VALUES(?,?,?,?,?)").run(
            seq,
            id,
            cents,
            percent,
            result,
          );
        }
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      return send(200, health());
    }
    send(404, {});
  } catch {
    send(409, { error: "Invalid batch" });
  }
}).listen(18640, "127.0.0.1");
