import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
const BASE = 170000;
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
    get(id) {
      const v = get.get(id);
      return v ? [id, v.a, v.r] : null;
    },
    rows: () => all.all(),
    close: () => db.close(),
  };
}
