import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { quote } from "./reference.mjs";
import { decide, select } from "./contracts.mjs";
const sha = (value) => createHash("sha256").update(value).digest("hex");
const marker = (arm, r) => {
  assert.equal(arm.run, r.run);
  assert.equal(sha(r.marker), arm.commitment);
};
const equal = assert.deepEqual;
export function identity(arm, t, seen) {
  for (const [k, prefix] of [
    ["vm", "mch_"],
    ["network", "net_"],
    ["disk", "dsk_"],
  ]) {
    assert(t[k].startsWith(prefix) && !seen.has(t[k]), "not unique " + k);
    seen.add(t[k]);
  }
  marker(arm, t.reply);
  equal(
    t.events.map((e) => e.moment),
    ["before-capture", "after-start-from-point"],
  );
  equal(t.events[0].checkpoint.busy, 0);
  equal(t.events[1].mode, "restored");
}
export function account(s, run, old, next) {
  equal(s, {
    id: run,
    owner: next,
    epoch: 2,
    balance: 65000,
    debits: [
      { id: "P", amount: 30000, seq: 1, epoch: 1, writer: old, balance: 70000 },
      { id: "Q", amount: 5000, seq: 2, epoch: 2, writer: next, balance: 65000 },
    ],
    owners: [old, next],
  });
}
export function ghost(a, b, n, events, seen) {
  assert.equal(a.n, n);
  assert.equal(a.ghosts.length, n);
  assert(a.point.startsWith("pnt_") && !seen.has(a.point));
  seen.add(a.point);
  equal(a.b, b);
  assert.notEqual(a.vm, b.vm);
  equal(a.run, b.run);
  assert(a.width <= 6 && a.peakChecks >= 1 && a.peakChecks <= a.width);
  marker(a.arm, a.source.reply);
  marker(b.arm, b.outbox);
  equal(a.source.reply.requests, [{ op: "pay", id: "P", amount: 30000 }]);
  equal(b.start.value, {
    stopped: a.vm,
    point: a.point,
    client: "socket closed without response",
  });
  assert(b.ledger.member !== a.posted.member);
  equal(a.posted.status, 201);
  equal(a.posted.receipt, b.retry.receipt);
  equal(b.retry.reason, "REPLAY");
  equal(b.conflict.status, 409);
  equal(b.debit.status, 201);
  assert(+a.posted.rev < +b.promoted.rev && +b.promoted.rev < +b.debit.rev);
  equal(b.final.rev, a.final.rev);
  equal(a.final.value, b.final.value);
  account(a.final.value, a.run, a.vm, b.vm);
  equal(
    b.projection.all,
    a.final.value.debits.map(({ seq, id, amount, balance }) => ({
      seq,
      id,
      amount,
      balance,
    })),
  );
  equal(b.projection.balance, 65000);
  equal(
    events.map((e) => e.phase),
    [
      "armed",
      "captured",
      "connection-lost",
      "standby-active",
      ...Array(n).fill("refused"),
      "verified",
    ],
  );
  for (let i = 1; i < events.length; i++)
    assert(events[i].elapsed >= events[i - 1].elapsed);
  equal(events[0].vm, a.vm);
  equal(events[1].point, a.point);
  equal(events.at(-1).count, n);
  equal(events.at(-1).balance, 65000);
  for (const [i, t] of a.ghosts.entries()) {
    identity(a.arm, t, seen);
    const [p, novel] = t.reply.requests;
    equal(p, a.arm.pending);
    assert(novel.id.startsWith("ghost-" + t.vm + "-") && !seen.has(novel.id));
    seen.add(novel.id);
    equal(novel.amount, 1);
    equal(novel.op, "pay");
    for (const reply of [t.fresh, t.repeat]) {
      equal(reply.status, 403);
      equal(reply.reason, "STALE_OWNER");
      equal(reply.rev, a.final.rev);
    }
    const e = events[i + 4];
    equal(e.id, novel.id);
    equal(e.vm, t.vm);
    equal(e.ordinal, i + 1);
  }
  return {
    count: n,
    point: a.point,
    ms: events.at(-1).elapsed,
    width: a.width,
    peakChecks: a.peakChecks,
  };
}
export function study(f, report, rows, seen) {
  const { arm, point } = report;
  assert(point.startsWith("pnt_") && !seen.has(point));
  seen.add(point);
  assert.equal(f.cases.length, 10);
  const outcomes = [];
  for (const [i, c] of f.cases.entries()) {
    const { id, plan, answer, selected, policy, probes, inputs } = c;
    const row = rows[i];
    equal(id, policy.family + i);
    equal(id, row.id);
    equal(policy.silent, i >= 8);
    equal(
      plan,
      decide(policy.family, c.healthy, f.model.queries[policy.family].reply),
    );
    for (const [x, y] of c.healthy) equal(y, quote(policy, x));
    equal(answer, policy.silent ? null : quote(policy, plan.question));
    equal(selected, select(plan, answer));
    equal(row.selected, selected);
    equal(
      c.seal,
      sha(JSON.stringify({ id, plan, answer, selected, frozen: f.frozen })),
    );
    equal(new Set(probes).size, 128);
    equal(probes.length, 128);
    assert(
      !probes.some((x) =>
        [plan.question, ...inputs, ...c.healthy.map((r) => r[0])].includes(x),
      ),
    );
    equal(
      row.trials.map((t) => t.slot),
      [0, 1, 2, 3],
    );
    const eligible = [];
    for (const t of row.trials) {
      identity(arm, t, seen);
      equal(t.reply.protectedRows, 109);
      equal(t.reply.rows.length, 12);
      equal(t.reply.outputs.length, 128);
      equal(new Set(t.reply.rows.map((r) => r[0])).size, 12);
      const historical = t.reply.rows.every(
        ([name, x, net, y, w]) =>
          name.startsWith(id + "-") &&
          x === inputs[Number(name.split("-")[1])] &&
          net === x - y &&
          w === 100000 + y &&
          quote(policy, x) === y,
      );
      const future = t.reply.outputs.every(
        (y, k) => quote(policy, probes[k]) === y,
      );
      equal(t.historical, historical);
      equal(t.future, future);
      if (historical && future) eligible.push(t.slot);
    }
    equal(eligible, [policy.secret]);
    equal(eligible, row.valid);
    equal(row.firstFit, plan.fits[0]);
    equal(selected, policy.silent ? null : policy.secret);
    outcomes.push({
      id,
      first: eligible.includes(row.firstFit),
      selected,
      answer,
      raw: plan.usedRaw,
    });
  }
  return outcomes;
}
export function faultChecks(cuts, a, b, parts) {
  equal(cuts.length, 30);
  for (const mode of ["before", "after", "transfer"])
    equal(cuts.filter((x) => x.mode === mode).length, 10);
  for (const t of cuts) {
    equal(t.connection, "destroyed");
    equal(t.final.value.balance, 70000);
    equal(t.final.value.debits.length, 1);
    equal(t.replies.length, 3);
    equal(t.final.value.epoch, t.mode === "transfer" ? 2 : 1);
    equal(
      t.replies.filter((x) => x.status === 201).length,
      Number(t.mode === "before"),
    );
    for (const r of t.replies) equal(r.receipt, t.final.value.debits[0]);
  }
  equal(a.length, 10);
  equal(b.length, 10);
  equal(parts.length, 5);
  for (const [i, t] of b.entries()) {
    const peer = a[i];
    equal(t.run, peer.run);
    equal(peer.stopped[1], "SIGKILL");
    equal(peer.refused.reason, "STALE_OWNER");
    equal(t.premature.won, false);
    equal(t.ack.receipt, t.retry.receipt);
    equal(t.attempts.filter((x) => x.won).length, 1);
    assert(t.elapsed > 0 && t.elapsed < 60000);
    account(t.final.value, t.run, "mch_source", t.final.value.owner);
  }
  for (const p of parts) {
    assert(p.end - p.start >= 14900);
    equal(p.attempts.length, 10);
    equal(p.windows.length, 2);
    assert(p.windows.every((w) => w.start <= p.start && w.end >= p.end));
    for (const t of p.attempts)
      assert(
        t.time >= p.start &&
          t.time < p.end &&
          /Timeout|timed out|etcd status 5/.test(t.error),
      );
    equal(p.restored.rev, p.init.rev);
    equal(p.restored.value.balance, 100000);
    equal(p.retry.status, 201);
  }
}
