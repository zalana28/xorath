import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db, setup, reserve, settle } from "../src/db.ts";
test("concurrent reservations cannot spend the same balance", async () => {
  try {
    await setup();
    const acct = "test-" + randomUUID(),
      one = randomUUID(),
      two = randomUUID();
    const result = await Promise.allSettled([
      reserve(acct, one, 500, 400),
      reserve(acct, two, 500, 200),
    ]);
    assert.equal(result.filter((x) => x.status === "fulfilled").length, 1);
    const id = result[0].status === "fulfilled" ? one : two;
    assert.equal(await settle(id, 170), 1);
    assert.equal(await settle(id, 170), 0);
    const { rows } = await db.query(
      "SELECT held,spent FROM fl_budget WHERE account=$1",
      [acct],
    );
    assert.deepEqual(rows, [{ held: 0, spent: 170 }]);
  } finally {
    await db.end();
  }
});
