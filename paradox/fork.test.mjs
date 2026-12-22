import test from "node:test";
import assert from "node:assert/strict";
import { json } from "./verify.mjs";
import { verifyRace, hash, encode } from "./vmfork/validation.mjs";
test("A byte offset can be valid for the kernel and invalid for a UTF-8 decoder", () => {
  const f = json("python/eight");
  const bytes = Buffer.from(encode(f.tail));
  assert.throws(() =>
    new TextDecoder("utf-8", { fatal: true }).decode(
      bytes.subarray(0, f.parked.checkpoint.offset),
    ),
  );
  assert.equal(hash(bytes), f.sourceHashes["tail.ndjson"]);
  assert.equal(verifyRace(f).count, 8);
});
for (const [label, change] of Object.entries({
  "two valid continuations": (r) => {
    const w = r.branches.find((b) => b.vm === r.after.machine);
    const other = r.branches.find((b) => b.vm !== r.after.machine);
    Object.assign(other.reply, {
      result: w.reply.result,
      receipt: w.reply.receipt,
    });
  },
  "another machine was routed": (r) => (r.portAfter.machine = r.source),
  "the port was reallocated": (r) => (r.portAfter.id = "invalid"),
  "a CAS loser could also publish": (r) => (r.secondClaim = { rev: "1000" }),
  "another contender was still running": (r) => r.surviving.push(r.source),
  "the old random state leaked into a reseeded stream": (r) =>
    (r.branches[0].reply.nonce = r.branches[1].reply.nonce),
  "index was reassigned": (r) => (r.branches[0].reassigned = true),
  "a branch returned duplicate charges": (r) =>
    r.after.result.rows.push(r.after.result.rows[0]),
  "process state was replaced": (r) => (r.branches[1].reply.marker = "new"),
  "transaction was closed at capture": (r) =>
    (r.parked.checkpoint.transaction = false),
  "a proposed result changed": (r) => r.branches[0].reply.result.rows[0][2]++,
}))
  test("Reject if " + label, () => {
    const r = json("python/eight");
    change(r);
    assert.throws(() => verifyRace(r));
  });
