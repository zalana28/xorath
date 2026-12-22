import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { fee } from "./fee.mjs";
import { total } from "./total.mjs";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, chmodSync } from "node:fs";
const hash = (v) => createHash("sha256").update(v).digest("hex");
const file = "ledger.sqlite";
let db = new DatabaseSync(file);
db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL");
const OLD = 169000;
function transaction(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const v = fn();
    db.exec("COMMIT");
    return v;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
function append(rows) {
  const prev = db.prepare("SELECT amount,rebate FROM payments WHERE id=?");
  const add = db.prepare(
    "INSERT INTO payments VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
  );
  let n = 0;
  for (const [id, a, r] of rows) {
    assert(
      [id, a, r].every(Number.isSafeInteger) &&
        id > 170000 &&
        id < 1e8 &&
        a > 0 &&
        a < 1e7 &&
        r >= 0 &&
        r <= a,
    );
    const f = fee(a);
    if (add.run(id, a, r, f, total(a, f, r)).changes) n++;
    else {
      const old = prev.get(id);
      assert(old.amount === a && old.rebate === r, "Conflicting ID");
    }
  }
  return n;
}
function tail() {
  const q = db.prepare("SELECT * FROM payments WHERE id>? ORDER BY id");
  q.setReturnArrays(true);
  return q.all(OLD);
}
function audit() {
  const legacy = hash(
    db
      .prepare(
        "SELECT group_concat(line,'|') AS s FROM (SELECT id||','||amount||','||rebate||','||fee||','||total AS line FROM payments WHERE id<=? ORDER BY id)",
      )
      .get(OLD).s,
  );
  const rest = tail();
  return {
    legacy,
    digest: hash(JSON.stringify([legacy, hash(JSON.stringify(rest))])),
    integrity: db.prepare("PRAGMA integrity_check").get().integrity_check,
    count: db.prepare("SELECT COUNT(*) n FROM payments").get().n,
    sample: rest[1],
  };
}
function run({ key, op, schema, edits, rows, ids }) {
  switch (op) {
    case "seed":
      db.exec(schema);
      return transaction(() => {
        db.exec(
          "WITH RECURSIVE old(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM old WHERE x<169000) INSERT INTO payments SELECT x,x%2000+400,5,7,x%2000+402 FROM old",
        );
        const add = db.prepare("INSERT INTO payments VALUES(?,?,?,?,?)");
        for (const row of rows) add.run(...row);
        return OLD + rows.length;
      });
    case "metrics":
      return {
        pid: process.pid,
        rss: process.memoryUsage.rss(),
        fd: readdirSync("/proc/self/fd").length,
        cpu: process.cpuUsage(),
        io: readFileSync("/proc/self/io", "utf8").trim(),
      };
    case "lookup": {
      const q = db.prepare("SELECT * FROM payments WHERE id=?");
      q.setReturnArrays(true);
      return q.get(key);
    }
    case "audit":
      return audit();
    case "tail":
      return tail();
    case "freeze":
      return db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get();
    case "lock": {
      db.close();
      chmodSync(file, 0o400);
      db = new DatabaseSync(file, { readOnly: true });
      db.exec("PRAGMA query_only=ON");
      return db.prepare("PRAGMA query_only").get().query_only;
    }
    case "repair":
      return transaction(() => {
        db.exec(
          "CREATE TEMP TABLE damaged(id INTEGER PRIMARY KEY CHECK(id>169000 AND id<=170000))",
        );
        const add = db.prepare("INSERT INTO damaged VALUES(?)");
        for (const id of ids) add.run(id);
        return edits.map((q) => db.prepare(q).run().changes);
      });
    case "append":
      return transaction(() => append(rows));
    case "probe": {
      db.exec("SAVEPOINT test");
      try {
        append(rows);
        const q = db.prepare("SELECT * FROM payments WHERE id=?");
        q.setReturnArrays(true);
        return rows.map(([id]) => q.get(id));
      } finally {
        db.exec("ROLLBACK TO test; RELEASE test");
      }
    }
    case "exit":
      db.close();
      process.exit(0);
      break;
    default:
      throw Error("Unknown operation");
  }
}
process.on("message", (m) => {
  try {
    process.send({ id: m.id, reply: run(m) });
  } catch (e) {
    process.send({ id: m.id, error: e.message });
  }
});
