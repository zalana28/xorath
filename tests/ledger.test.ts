import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db, reserve, settle, setup } from "../src/db.ts";
test("T15 overrun holds the allocation and stops new jobs", async () => {
  try {
    await setup();
    const account = "test-" + randomUUID(),
      id = randomUUID();
    await assert.rejects(reserve(account, id, 500, NaN));
    await assert.rejects(reserve(account, id, 500, 501));
    await reserve(account, id, 500, 250);
    await assert.rejects(settle(id, 251), /blocked/);
    await assert.rejects(reserve(account, randomUUID(), 500, 1));
    assert.deepEqual(
      (
        await db.query(
          "SELECT spent,held,blocked FROM fl_budget WHERE account=$1",
          [account],
        )
      ).rows[0],
      { spent: 0, held: 250, blocked: true },
    );
  } finally {
    await db.end();
  }
});
