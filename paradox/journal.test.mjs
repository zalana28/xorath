import { test } from "node:test";
import assert from "node:assert/strict";
import { initial, transition as tx, P, Q } from "./journal.mjs";
const a = { machine: "mch_one", epoch: 1, run: "client1" },
  b = { ...a, epoch: 2, machine: "mch_two" };
const s = initial(a.run, a.machine),
  posted = tx(s, a, P),
  promoted = tx(posted.next, a, { op: "promote", target: b.machine }).next;
test("one receipt survives ownership change", () => {
  assert.deepEqual(tx(promoted, b, P).receipt, posted.receipt);
  assert.equal(tx(promoted, b, Q).next.balance, 65000);
  assert.equal(tx(promoted, b, { ...P, amount: 1 }).status, 409);
  assert.equal(tx(promoted, b, { ...Q, amount: 70001 }).status, 422);
});
test("fence independent of idempotency key", () => {
  for (const ctx of [
    a,
    { ...a, epoch: 2 },
    { ...b, epoch: 1 },
    { ...b, epoch: 3 },
  ])
    for (const m of [
      P,
      Q,
      { ...Q, id: "never-seen" },
      { op: "promote", target: "mch_intruder" },
    ]) {
      assert.deepEqual(tx(promoted, ctx, m), {
        status: 403,
        reason: "STALE_OWNER",
      });
    }
});
test("invalid inputs cannot create debit", () => {
  for (const amount of [NaN, Infinity, 0, -1, 1.2, 2 ** 53, "7", null])
    assert.throws(() => tx(s, a, { ...P, amount }));
  assert.throws(() => tx(promoted, { ...b, run: "another" }, P));
  assert.throws(() => tx(promoted, b, { op: "promote", target: a.machine }));
});
