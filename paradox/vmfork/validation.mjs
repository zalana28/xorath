import assert from "node:assert/strict";
import { createHash } from "node:crypto";
export const hash = (x) => createHash("sha256").update(x).digest("hex");
export function expected(prefix, tail) {
  const rows = structuredClone(prefix),
    outcomes = [];
  for (const [tenant, key, amount] of tail) {
    const found = rows.find(([a, b]) => a === tenant && b === key);
    if (!found) {
      rows.push([tenant, key, amount]);
      outcomes.push(201);
    } else outcomes.push(found[2] === amount ? 200 : 409);
  }
  return {
    outcomes,
    rows,
    cursor: Buffer.byteLength(encode(tail)),
    transaction: false,
  };
}
export const encode = (tail) =>
  tail.map((row) => JSON.stringify(row) + "\n").join("");
export function checkBranches(r) {
  const { source, branches, prefix, tail, point, plans, parked } = r;
  assert(
    point.startsWith("pnt_") &&
      parked.phase === "parked" &&
      parked.checkpoint.transaction,
  );
  assert.equal(
    parked.checkpoint.offset,
    Buffer.from(encode(tail)).indexOf(0xc3) + 1,
  );
  assert.equal(branches.length, plans.length);
  assert.equal(parked.count, plans.length);
  assert.equal(new Set(plans.map(JSON.stringify)).size, plans.length);
  const control = expected(prefix, tail);
  const winners = [];
  const ids = new Set([source]);
  for (const [i, b] of branches.entries()) {
    const p = b.reply;
    for (const k of ["vm", "network", "disk"]) {
      assert(b[k] && !ids.has(b[k]));
      ids.add(b[k]);
    }
    assert.equal(p.phase, "proposed");
    assert.equal(p.machine, b.vm);
    assert.equal(p.source, source);
    assert.equal(p.pid, parked.pid);
    assert.equal(p.resumed_pid, p.pid);
    assert.equal(hash(p.marker), parked.commitment);
    assert.deepEqual(p.checkpoint, parked.checkpoint);
    assert.equal(p.index, i);
    assert.equal(p.start_ns, parked.start_ns);
    assert.equal(p.receipt, hash(JSON.stringify(p.result)));
    assert.deepEqual(
      b.events.map((e) => e.moment),
      ["before-capture", "after-start-from-point"],
    );
    assert.equal(b.events[0].commitment, parked.commitment);
    assert.equal(b.events[1].phase, "clone");
    assert.equal(b.reassigned, false);
    if (JSON.stringify(p.result) === JSON.stringify(control)) winners.push(b);
  }
  assert.equal(new Set(branches.map((b) => b.reply.inherited)).size, 1);
  assert.equal(
    new Set(branches.map((b) => b.reply.nonce)).size,
    branches.length,
  );
  assert.equal(winners.length, 1, "Must have exactly one correct import");
  return winners[0];
}
export function verifyRace(r) {
  const winner = checkBranches(r);
  assert.equal(r.before.machine, r.source);
  assert.equal(r.before.phase, "parked");
  assert.equal(r.portBefore.id, r.portAfter.id);
  assert.equal(r.portBefore.port, r.portAfter.port);
  assert.equal(r.portBefore.machine, r.source);
  assert.equal(r.portAfter.machine, winner.vm);
  assert.equal(r.after.machine, winner.vm);
  assert.equal(r.after.receipt, winner.reply.receipt);
  assert.equal(r.after.phase, "published");
  assert.deepEqual(r.after.result, winner.reply.result);
  assert.equal(r.owner.value.vm, winner.vm);
  assert.equal(r.owner.value.receipt, winner.reply.receipt);
  assert.equal(r.secondClaim, null);
  assert.deepEqual(r.surviving, [winner.vm]);
  assert.equal(r.closed, true);
  return {
    count: r.branches.length,
    point: r.point,
    index: winner.reply.index,
    port: r.portAfter.port,
    winner: winner.vm,
  };
}
