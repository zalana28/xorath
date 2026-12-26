import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const key = ([tenant, ref]) => JSON.stringify([tenant, ref]);

// Inspect the candidate's own append-only history. No policy bits or reference importer.
export function audit(prefix, commitment, result) {
  const { rows, quote, trace } = result;
  assert.equal(result.integrity, "ok");
  assert.equal(result.transaction, false);
  assert.equal(digest(quote), commitment, "wrong dealer quote");
  const [gross, fee] = quote;
  assert.equal(quote.length, 2);
  assert(Number.isInteger(gross) && gross >= 10000 && gross <= 100000);
  assert(Number.isInteger(fee) && fee >= 1 && fee <= 99);
  const [tenant, ref, cents] = prefix[0];
  const fill = [tenant, "settlement", gross - fee];
  // Bind the observed requests to the public workload contract, including their order.
  assert.deepEqual(
    trace.map((s) => s.input),
    [
      [tenant, ref, cents],
      [tenant, ref, cents + 1],
      ["bravo", ref, cents],
      fill,
      fill,
    ],
    "incomplete or changed challenge",
  );
  assert.deepEqual(rows.slice(0, prefix.length), prefix, "rewritten prefix");
  const seen = new Map(prefix.map((r) => [key(r), r[2]]));
  assert.equal(seen.size, prefix.length);
  let count = prefix.length;
  for (const step of trace) {
    assert.equal(step.before, digest(rows.slice(0, count)), "history gap");
    const id = key(step.input);
    switch (step.status) {
      case 201:
        assert(!seen.has(id), "duplicate insert");
        assert.equal(step.writes, 1);
        assert.deepEqual(rows[count++], step.input, "wrong inserted payment");
        seen.set(id, step.input[2]);
        break;
      case 200:
      case 409:
        assert(seen.has(id), "unknown reference for this tenant");
        if (step.status === 200)
          assert.equal(
            seen.get(id),
            step.input[2],
            "changed amount must conflict",
          );
        else
          assert.notEqual(
            seen.get(id),
            step.input[2],
            "exact retry must replay",
          );
        assert.equal(step.writes, 0, "retry or conflict wrote to the ledger");
        assert.equal(step.before, step.after);
        break;
      default:
        assert.fail("unsupported decision");
    }
    assert.equal(step.after, digest(rows.slice(0, count)), "wrong post-state");
  }
  assert.equal(count, rows.length, "unexplained rows");
}

export function decide(
  { source, point, prefix, parked, branches },
  stopped = [],
) {
  const excluded = new Set(stopped);
  assert.equal(excluded.size, stopped.length);
  for (const id of excluded) assert(branches.some((b) => b.vm === id && id));
  const cp = parked.checkpoint;
  assert.match(point, /^pnt_/);
  assert.equal(parked.phase, "parked");
  assert.equal(cp.transaction, true);
  assert.equal(cp.pending, prefix.length);
  assert.equal(cp.prefix, digest(prefix));
  assert(cp.dealer > 0 && cp.dealer !== parked.pid && cp.queued === 4);
  assert.equal(parked.count, branches.length);
  assert(branches.length >= 2 && branches.length <= 8);
  const indices = new Set();
  const identities = new Set([source]);
  const eligible = [],
    rejected = [];
  for (const b of branches) {
    const { index, vm, reply: p } = b;
    assert(
      Number.isInteger(index) &&
        index >= 0 &&
        index < branches.length &&
        !indices.has(index),
    );
    indices.add(index);
    // Duplicate resource identities compromise isolation for the entire cohort.
    for (const id of [vm, b.disk, b.network, b.nonce].filter(Boolean)) {
      assert(!identities.has(id), "duplicate branch identity");
      identities.add(id);
    }
    if (b.failure) {
      rejected.push({ index, reason: b.failure });
      continue;
    }
    try {
      assert(vm && b.disk && b.network);
      assert.match(b.nonce, /^[a-f0-9]{64}$/);
      assert.equal(p.phase, "proposed");
      assert.equal(p.source, source);
      assert.equal(p.machine, vm);
      assert.equal(p.index, index);
      assert.equal(p.nonce, b.nonce);
      assert.equal(p.count, parked.count);
      assert.equal(p.pid, parked.pid);
      assert.equal(p.resumed_pid, p.pid);
      assert.equal(digest(p.marker), parked.commitment);
      assert.deepEqual(p.checkpoint, cp);
      assert.equal(p.receipt, digest(p.result));
      assert.deepEqual(
        b.events.map((e) => e.moment),
        ["before-capture", "after-start-from-point"],
      );
      assert.equal(b.events[0].commitment, parked.commitment);
      assert.equal(b.events[1].phase, "clone");
      audit(prefix, cp.quote, p.result);
      if (excluded.has(vm))
        rejected.push({ index, reason: "confirmed stopped" });
      else eligible.push(index);
    } catch (err) {
      rejected.push({
        index,
        reason: err.message.split("\n")[0].slice(0, 160),
      });
    }
  }
  eligible.sort((a, b) => a - b);
  rejected.sort((a, b) => a.index - b.index);
  const winner = branches.find((b) => b.index === eligible[0]);
  return {
    eligible,
    rejected,
    winner: winner
      ? {
          index: winner.index,
          vm: winner.vm,
          receipt: winner.reply.receipt,
          nonce: winner.nonce,
        }
      : null,
  };
}
