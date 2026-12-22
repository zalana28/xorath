import { DatabaseSync } from "node:sqlite";
import { input, fingerprint, BASE } from "./data.mjs";
import { fee } from "./fee.mjs";
import { total } from "./total.mjs";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
const db = new DatabaseSync("ledger.sqlite");
db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL");
const sql = "SELECT id,amount,rebate,fee,total FROM payments ORDER BY id";
function transaction(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const r = fn();
    db.exec("COMMIT");
    return r;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
function append(rows) {
  const add = db.prepare(
    "INSERT INTO payments VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
  );
  const prev = db.prepare("SELECT amount, rebate FROM payments WHERE id=?");
  let inserted = 0;
  for (const [id, a, r] of rows) {
    assert(
      Number.isSafeInteger(id) &&
        id > 0 &&
        id <= 1e8 &&
        Number.isSafeInteger(a) &&
        a > 0 &&
        a < 1e7 &&
        Number.isSafeInteger(r) &&
        r >= 0 &&
        r <= a,
    );
    const f = fee(a);
    if (add.run(id, a, r, f, total(a, f, r)).changes) inserted++;
    else {
      const old = prev.get(id);
      assert(old.amount === a && old.rebate === r, "Conflicting ID");
    }
  }
  return inserted;
}
function audit() {
  const info = db
    .prepare(
      "SELECT count(*) AS count, sum(fee != ((amount+99)/100) OR total != amount + ((amount+99)/100) - rebate) AS wrong FROM payments",
    )
    .get();
  const stmt = db.prepare(sql);
  stmt.setReturnArrays(true);
  return {
    ...info,
    integrity: db.prepare("PRAGMA integrity_check").get().integrity_check,
    digest: fingerprint(stmt.iterate()),
    sample: db.prepare("SELECT * FROM payments WHERE id=99001").get(),
  };
}
function run({ op, seed, schema, edits, rows }) {
  switch (op) {
    case "seed":
      db.exec(schema);
      return transaction(() => {
        const add = db.prepare("INSERT INTO payments VALUES(?,?,?,?,?)");
        const old = BASE - 1000;
        for (let i = 1; i <= old; i++) {
          const [id, a, r] = input(i, seed),
            f = Math.trunc((a + 99) / 100);
          add.run(id, a, r, f, a + f - r);
        }
        return (
          old +
          append(
            Array.from({ length: 1000 }, (_, i) => input(old + i + 1, seed)),
          )
        );
      });
    case "metrics":
      return {
        pid: process.pid,
        rss: process.memoryUsage.rss(),
        fd: readdirSync("/proc/self/fd").length,
        cpu: process.cpuUsage(),
        io: readFileSync("/proc/self/io", "utf8").trim(),
      };
    case "audit":
      return audit();
    case "freeze":
      return db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get();
    case "lock":
      db.exec("PRAGMA query_only=ON");
      return db.prepare("PRAGMA query_only").get().query_only;
    case "repair":
      return transaction(() => edits.map((s) => db.prepare(s).run().changes));
    case "append":
      return transaction(() => append(rows));
    case "probe": {
      db.exec("SAVEPOINT canary");
      try {
        append(Array.from({ length: 50 }, (_, i) => input(200001 + i, seed)));
        return db
          .prepare(
            "SELECT count(*) AS failed FROM payments WHERE id>200000 AND (fee != ((amount+99)/100) OR total != amount + ((amount+99)/100) - rebate)",
          )
          .get().failed;
      } finally {
        db.exec("ROLLBACK TO canary; RELEASE canary");
      }
    }
    case "exit":
      db.close();
      process.exit(0);
      break;
    default:
      throw Error("Bad command");
  }
}
process.on("message", (m) => {
  try {
    process.send({ id: m.id, reply: run(m) });
  } catch (e) {
    process.send({ id: m.id, error: e.message });
  }
});
