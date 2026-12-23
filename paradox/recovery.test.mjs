import test from "node:test";
import assert from "node:assert/strict";
import { confirmPromotion, transient, retry } from "./recovery.mjs";
import { initial, transition } from "./journal.mjs";

const owner = { run: "test", machine: "mch_a", epoch: 1 };
const prior = initial("test", "mch_a");
const first = { rev: "30", value: prior };
const next = transition(prior, owner, { op: "promote", target: "mch_b" }).next;

test("Only transport failures and gateway interruptions qualify", () => {
  for (const status of [502, 503, 504])
    assert(transient(Error("etcd status " + status)));
  for (const status of [401, 403, 409, 500])
    assert(!transient(Error("etcd status " + status)));
  assert(!transient(new SyntaxError("malformed reply")));
});

test("Unavailable reads never authorize a takeover", async () => {
  await assert.rejects(
    retry(
      "lease",
      [],
      () => {
        throw Error("etcd status 503");
      },
      0,
    ),
    /503/,
  );
  await assert.rejects(
    confirmPromotion(
      first,
      next,
      () => first,
      () => ({ value: owner }),
      assert.fail,
      [],
    ),
    /live lease/,
  );
});

test("Only the exact recovery record resolves an uncertain promotion", async () => {
  assert.deepEqual(
    await confirmPromotion(
      first,
      next,
      () => ({ rev: "31", value: structuredClone(next) }),
      assert.fail,
      assert.fail,
      [],
    ),
    { revision: "31", recovered: true },
  );
  for (const value of [
    { ...next, owner: "mch_c" },
    { ...next, balance: 90000 },
    { ...next, epoch: 3 },
    first.value,
  ]) {
    await assert.rejects(
      confirmPromotion(
        first,
        next,
        () => ({ rev: "31", value }),
        assert.fail,
        assert.fail,
        [],
      ),
      /revision changed/,
    );
  }
});

test("After a lost reply, the next read must resolve ownership before another CAS", async () => {
  let state = first,
    writes = 0;
  const events = [];
  const result = await confirmPromotion(
    first,
    next,
    () => state,
    () => ({ value: null }),
    () => {
      writes++;
      state = { value: next, rev: "32" };
      throw Error("etcd status 503");
    },
    events,
  );
  assert.equal(writes, 1);
  assert.equal(events.length, 1);
  assert.deepEqual(result, { revision: "32", recovered: true });
});
