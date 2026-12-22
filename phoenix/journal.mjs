import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { once } from "node:events";
import assert from "node:assert/strict";
import { BASE, MORE, input } from "./data.mjs";
export function journal(file) {
  const db = new DatabaseSync(file);
  db.exec(
    "PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;CREATE TABLE IF NOT EXISTS queue (id INTEGER PRIMARY KEY, amount INTEGER NOT NULL, rebate INTEGER NOT NULL) STRICT",
  );
  const insert = db.prepare(
    "INSERT INTO queue VALUES(?,?,?) ON CONFLICT(id) DO NOTHING",
  );
  const read = db.prepare("SELECT * FROM queue WHERE id=?");
  const ordered = db.prepare("SELECT * FROM queue ORDER BY id");
  ordered.setReturnArrays(true);
  function accept(rows) {
    assert(Array.isArray(rows) && rows.length && rows.length <= 200);
    db.exec("BEGIN IMMEDIATE");
    try {
      let count = 0;
      for (const [id, amount, rebate] of rows) {
        assert(
          Number.isSafeInteger(id) &&
            id > BASE &&
            id <= 1e8 &&
            Number.isSafeInteger(amount) &&
            amount > 0 &&
            amount < 1e7 &&
            Number.isSafeInteger(rebate) &&
            rebate >= 0 &&
            rebate <= amount,
        );
        if (insert.run(id, amount, rebate).changes) count++;
        else {
          const prior = read.get(id);
          assert(
            prior.amount === amount && prior.rebate === rebate,
            "ID conflict",
          );
        }
      }
      db.exec("COMMIT");
      return count;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  return { accept, rows: () => ordered.all(), close: () => db.close() };
}
export const ms = (start) =>
  Math.round((performance.now() - start) * 100) / 100;
export async function traffic(file, seed) {
  const store = journal(file);
  const server = createServer(async (req, res) => {
    try {
      assert(req.url === "/payments" && req.method === "POST");
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        assert(body.length < 32000);
      }
      const inserted = store.accept(JSON.parse(body));
      res.writeHead(202).end(String(inserted));
    } catch {
      res.writeHead(409).end("rejected");
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const timings = [],
    start = performance.now();
  let accepted = 0;
  try {
    for (let i = 0; i < MORE; i += 100) {
      const rows = Array.from({ length: 100 }, (_, k) =>
        input(i + k + BASE + 1, seed),
      );
      const t = performance.now();
      const response = await fetch(
        "http://127.0.0.1:" + server.address().port + "/payments",
        { method: "POST", body: JSON.stringify(rows) },
      );
      assert.equal(response.status, 202);
      const inserted = Number(await response.text());
      assert.equal(inserted, rows.length);
      accepted += inserted;
      timings.push(ms(t));
    }
  } finally {
    server.close();
    store.close();
  }
  const reopened = journal(file);
  try {
    const rows = reopened.rows();
    assert.equal(rows.length, accepted);
    for (const [i, row] of rows.entries())
      assert.deepEqual(row, input(BASE + i + 1, seed));
    return { rows, receipt: { accepted, timings, ms: ms(start), status: 202 } };
  } finally {
    reopened.close();
  }
}
