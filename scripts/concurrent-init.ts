import { setup, db } from "../src/db.ts";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
if (process.argv.includes("--worker")) {
  await setup();
  await db.end();
} else {
  // Each worker connects through its own pool to the same brand new schema.
  const schema = "init_" + randomUUID().replaceAll("-", "");
  try {
    await db.query("CREATE SCHEMA " + schema);
    await Promise.all(
      Array.from(
        { length: 6 },
        () =>
          new Promise<void>((resolve, reject) => {
            const child = spawn(
              process.execPath,
              ["--import", "tsx", "scripts/concurrent-init.ts", "--worker"],
              {
                env: { ...process.env, PGOPTIONS: "-c search_path=" + schema },
                stdio: "inherit",
              },
            );
            child.on("error", reject);
            child.on("exit", (code) =>
              code === 0 ? resolve() : reject(Error("DDL worker failed")),
            );
          }),
      ),
    );
    const tables = await db.query(
      "SELECT tablename FROM pg_tables WHERE schemaname=$1",
      [schema],
    );
    assert.deepEqual(tables.rows.map((r) => r.tablename).sort(), [
      "fl_allocations",
      "fl_audit",
      "fl_budget",
      "fl_runs",
    ]);
    console.log("PASS concurrent initialization, 6 pools and 4 tables");
  } finally {
    await db.query("DROP SCHEMA " + schema + " CASCADE");
    await db.end();
  }
}
