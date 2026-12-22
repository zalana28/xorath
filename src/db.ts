import { Pool } from "pg";
export const db = new Pool({ max: 6, connectionTimeoutMillis: 4000 });
export async function setup() {
  // Serialize concurrent first boots and migrations in one transaction.
  const conn = await db.connect();
  try {
    await conn.query("BEGIN");
    await conn.query("SELECT pg_advisory_xact_lock(3026996)");
    await conn.query(`CREATE TABLE IF NOT EXISTS fl_runs (
 id uuid PRIMARY KEY, owner text NOT NULL, dedupe text NOT NULL, kind text NOT NULL, platform text NOT NULL,
 state text NOT NULL, created timestamptz DEFAULT NOW(), updated timestamptz DEFAULT NOW(),
 events jsonb DEFAULT '[]', evidence jsonb, error text, reserved integer DEFAULT 0 CHECK(reserved>=0), UNIQUE(owner,dedupe));
 CREATE INDEX IF NOT EXISTS fl_owners ON fl_runs(owner,created);
 CREATE TABLE IF NOT EXISTS fl_budget (
 account text PRIMARY KEY, cap integer NOT NULL, held integer DEFAULT 0, spent integer DEFAULT 0,
 CHECK(cap>=held+spent AND held>=0 AND spent>=0));
 ALTER TABLE fl_budget ADD COLUMN IF NOT EXISTS blocked boolean DEFAULT false NOT NULL;
 CREATE TABLE IF NOT EXISTS fl_allocations(id uuid PRIMARY KEY,account text NOT NULL REFERENCES fl_budget(account),cost integer CHECK(cost>0),settled integer);
 CREATE TABLE IF NOT EXISTS fl_audit (seq bigserial PRIMARY KEY, id uuid NOT NULL, at timestamptz DEFAULT NOW(), action text NOT NULL, detail jsonb);`);
    await conn.query("COMMIT");
  } catch (error) {
    await conn.query("ROLLBACK");
    throw error;
  } finally {
    conn.release();
  }
}
export async function reserve(
  account: string,
  id: string,
  cap: number,
  cost: number,
) {
  if (![cap, cost].every((n) => Number.isSafeInteger(n) && n > 0))
    throw Error("Unknown rate");
  const conn = await db.connect();
  try {
    await conn.query("BEGIN");
    await conn.query(
      "INSERT INTO fl_budget(account,cap) VALUES ($1,$2) ON CONFLICT DO NOTHING",
      [account, cap],
    );
    const entry = await conn.query(
      "INSERT INTO fl_allocations(id,account,cost) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING *",
      [id, account, cost],
    );
    if (entry.rowCount) {
      const ok = await conn.query(
        "UPDATE fl_budget SET held=held+$1 WHERE account=$2 AND NOT blocked AND spent+held+$1<=LEAST(cap,$3)",
        [cost, account, cap],
      );
      if (!ok.rowCount) throw Error("Budget limit reached");
    } else {
      const same = await conn.query(
        "SELECT 1 FROM fl_allocations WHERE id=$1 AND account=$2 AND cost=$3 AND settled IS NULL",
        [id, account, cost],
      );
      if (!same.rowCount) throw Error("Reservation conflict");
    }
    await conn.query("COMMIT");
  } catch (e) {
    await conn.query("ROLLBACK");
    throw e;
  } finally {
    conn.release();
  }
}
export async function settle(id: string, charge: number) {
  if (!Number.isSafeInteger(charge) || charge < 0)
    throw Error("Invalid charge");
  const over = await db.query(
    "UPDATE fl_budget SET blocked=true WHERE account IN (SELECT account FROM fl_allocations WHERE id=$1 AND settled IS NULL AND cost<$2) RETURNING account",
    [id, charge],
  );
  if (over.rowCount)
    throw Error("Charge exceeds reservation. Account blocked pending review");
  const result = await db.query(
    `WITH bill AS (UPDATE fl_allocations SET settled=$2 WHERE id=$1 AND settled IS NULL AND $2<=cost RETURNING account,cost)
 UPDATE fl_budget AS b SET held=b.held-bill.cost,spent=b.spent+$2 FROM bill WHERE b.account=bill.account`,
    [id, charge],
  );
  return result.rowCount;
}
