import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { input, BASE, ms } from "./contract.mjs";
export function lease(file) {
  const db = new DatabaseSync(file);
  try {
    db.exec("BEGIN EXCLUSIVE");
  } catch (e) {
    db.close();
    throw e;
  }
  return () => db.close();
}
export function journal(file) {
  const db = new DatabaseSync(file);
  db.exec(
    "PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS queue(id INTEGER PRIMARY KEY,a INTEGER,r INTEGER) STRICT",
  );
  const put = db.prepare(
    "INSERT INTO queue VALUES(?,?,?) ON CONFLICT(id) DO NOTHING",
  );
  const get = db.prepare("SELECT a,r FROM queue WHERE id=?");
  const all = db.prepare("SELECT id,a,r FROM queue ORDER BY id");
  all.setReturnArrays(true);
  return {
    accept(row) {
      assert(Array.isArray(row) && row.length === 3);
      const [id, a, r] = row;
      assert(
        row.every(Number.isSafeInteger) &&
          id > BASE &&
          id < 1e8 &&
          a > 0 &&
          a < 1e7 &&
          r >= 0 &&
          r <= a,
      );
      const inserted = put.run(...row).changes;
      const old = get.get(id);
      assert(old.a === a && old.r === r, "Conflict");
      return inserted;
    },
    rows: () => all.all(),
    close: () => db.close(),
  };
}
export async function gateway(file, seed, port = 0) {
  const j = journal(file),
    auth = randomUUID();
  const server = createServer(async (req, res) => {
    try {
      assert(
        req.method === "POST" &&
          req.url === "/payments" &&
          req.headers.authorization === "Bearer " + auth,
      );
      let text = "";
      for await (const chunk of req) {
        text += chunk;
        assert(text.length < 256);
      }
      const n = j.accept(JSON.parse(text));
      res.writeHead(202).end(String(n));
    } catch {
      res.writeHead(409).end();
    }
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  const endpoint = "http://127.0.0.1:" + server.address().port + "/payments";
  async function post(row) {
    const r = await fetch(endpoint, {
      method: "POST",
      body: JSON.stringify(row),
      headers: { authorization: "Bearer " + auth },
      signal: AbortSignal.timeout(5000),
    });
    return [r.status, Number(await r.text())];
  }
  const start = performance.now(),
    samples = [];
  let phase = "before",
    on = true,
    count = 0;
  const traffic = (async () => {
    while (on) {
      const t = performance.now(),
        row = input(BASE + ++count, seed),
        stage = phase;
      try {
        const [status, inserted] = await post(row);
        samples.push([stage, ms(start), ms(t), status, inserted]);
      } catch {
        samples.push([stage, ms(start), ms(t), 0, 0]);
      }
      if (on) await wait(105);
    }
  })();
  return {
    endpoint,
    set: (p) => {
      phase = p;
    },
    rows: j.rows,
    async finish() {
      on = false;
      await traffic;
      const rows = j.rows();
      const duplicate = await post(rows[0]),
        conflict = await post([rows[0][0], rows[0][1] + 1, rows[0][2]]);
      assert.deepEqual(duplicate, [202, 0]);
      assert.equal(conflict[0], 409);
      assert.equal(rows.length, count);
      assert(samples.every((s) => s[3] === 202 && s[4] === 1));
      return { endpoint, samples, accepted: count, duplicate, conflict };
    },
    async close() {
      on = false;
      await traffic;
      await new Promise((resolve) => server.close(resolve));
      j.close();
    },
  };
}
