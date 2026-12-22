import { policy, compare } from "./prospect.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { digest, extract } from "../immortal/policy.mjs";
import { state } from "../immortal/contract.mjs";
import {
  issue,
  diagnose,
  choose,
  challenge,
  expected,
  samples,
  assess,
  locked,
  policies,
} from "./judge.mjs";
import { candidates, prompt } from "./plans.mjs";
import { ledger, permitted, payment } from "./fence.mjs";
export const json = (f) => JSON.parse(readFileSync(f));
const unique = (a) => {
  assert(a.every(Boolean));
  assert.equal(new Set(a).size, a.length);
};
const modelHash = json(
  new URL("../immortal/model.json", import.meta.url),
).sha256;
function branch(t, commitment, policy, plan, tests) {
  const f = issue(policy);
  assert.equal(digest(t.memory), commitment);
  assert.deepEqual(
    t.modules,
    ["fee", "total"].map((k) => digest((plan.code || f.code)[k])),
  );
  assert.equal(t.before.digest, state(f.records));
  assert.equal(t.before.count, 170000);
  assert.equal(t.before.integrity, "ok");
  assert.deepEqual(
    t.events.map((e) => [e.moment, e.mode]),
    [
      ["before-capture", "fenced"],
      ["after-start-from-point", "branch"],
    ],
  );
  assert.equal(t.events[0].wal.busy, 0);
  if (!t.failure)
    assert.deepEqual(
      t.observed.map((r) => r.slice(0, 3)),
      tests,
    );
  return assess(t, policy, tests);
}
export function verifyRace(r) {
  return checkRace(r, null);
}
export function verifyProspective(r, draw) {
  assert(Array.isArray(draw) && draw.length === 3);
  return checkRace(r, draw);
}
function checkRace(r, draw) {
  const p = draw
      ? policy(r.policy.id - 7, r.policy.unit)
      : policies[r.policy.id - 1],
    f = issue(p);
  assert.deepEqual(r.policy, p);
  assert.equal(r.cleaned, true);
  assert.equal(r.manifest, digest(f.manifest));
  assert.deepEqual(r.damaged, diagnose(f.records, f.manifest));
  assert.deepEqual(r.observed, {
    terms: { unit: p.unit, mode: p.mode },
    code: f.code,
    failures: samples.map(([id, a, b]) => [
      id,
      a,
      b,
      Math.floor(a / 1000),
      a - Math.floor(a / 1000) - b,
    ]),
  });
  const m = r.inference;
  assert.equal(m.modelHash, modelHash);
  const good = [];
  for (const a of m.attempts) {
    assert.equal(
      a.question,
      prompt(r.observed, a.i, a.v) +
        (a.k
          ? "\nUse only a single short arithmetic expression. No formatting."
          : ""),
    );
    assert.equal(extract(a.i, a.reply), a.expr);
    if (!a.rejected) good.push([a.v, a.i, a.expr]);
  }
  assert.deepEqual(
    good,
    m.sets.flatMap((set, v) => set.map((e, i) => [v, i, e])),
  );
  let plans;
  if (draw) {
    assert.deepEqual(p, draw[r.policy.id - 7]);
    const result = compare(m.sets, f.records, f.manifest);
    assert.deepEqual(result.fit, r.learning);
    plans = result.plans;
  } else plans = candidates(m.sets);
  assert.deepEqual(r.seal, {
    source: digest(r.observed),
    output: digest(m),
    plans: locked(plans),
    time: r.seal.time,
  });
  assert(
    r.draw.time >= r.seal.time &&
      r.seal.time > 0 &&
      r.inferenceMs > 0 &&
      r.totalMs >= r.durationMs &&
      r.forkMs > 0,
  );
  const tests = challenge(p, r.draw.nonce);
  assert.equal(digest(tests), r.draw.input);
  assert.equal(r.trials.length, draw ? 4 : 7);
  for (const key of ["machine", "disk", "network"])
    unique(r.trials.map((t) => t[key]));
  for (const [i, t] of r.trials.entries()) {
    assert.equal(t.slot, i);
    assert.equal(t.name, plans[i].name);
    assert(t.endMs >= t.readyMs && t.endMs <= r.forkMs);
    assert.deepEqual(
      t.reasons,
      branch(t, r.origin.commitment, p, plans[i], tests),
    );
  }
  assert.equal(r.winner, choose(r.trials));
  return r;
}
function stages(r) {
  const names = [
    "primary-40",
    "standby-23",
    "witness-41",
    "removal-requested",
    "primary-destroyed",
    "absence-verified",
    "certificate-issued",
    "survivor-active",
    "last-payment-verified",
  ];
  assert.deepEqual(
    r.timeline.map((t) => t.name),
    names,
  );
  const times = r.timeline.map((t) => t.time);
  assert(
    times.every((t, i) => Number.isInteger(t) && t >= (times[i - 1] || 1)),
  );
  return times;
}
export function verifyLoss(r, source) {
  assert(r.cleaned && r.absent && r.denied.refused);
  assert.equal(r.removal, "destroyed xorath-imm-sun");
  assert.equal(r.session, source.session);
  assert.equal(r.terms, source.policy.id);
  assert.equal(r.seal, source.seal.plans);
  assert.equal(r.slot, source.winner);
  assert.notEqual(r.slot, null);
  assert.notEqual(r.from, r.to);
  assert(permitted({ ...r, role: "standby" }, r.ticket));
  const p = source.policy,
    plan = candidates(source.inference.sets)[r.slot],
    limit = r.ticket.limit;
  const ts = stages(r);
  assert(r.count > limit && limit > 40);
  assert.equal(r.accepted.length, r.count);
  const rows = r.accepted.map(([id, t], i) => {
    assert.equal(id, 170001 + i);
    assert(Number.isInteger(t) && t >= 0 && t >= (r.accepted[i - 1]?.[1] || 0));
    return payment(id);
  });
  assert(r.accepted[40][1] >= ts[1] && r.accepted[40][1] <= ts[2]);
  assert(r.accepted[limit - 1][1] <= ts[6]);
  assert(r.accepted.at(-1)[1] >= ts[7] && r.accepted.at(-1)[1] <= ts[8]);
  assert.equal(r.ticket.digest, ledger(p, rows.slice(0, limit)));
  const a = r.primary,
    b = r.standby;
  unique([a.point, b.point]);
  unique([a.machine, b.machine, a.source, b.source]);
  unique([a.commitment, b.commitment]);
  function check(audit, host, count, mode) {
    assert.equal(audit.count, 170000 + count);
    assert.equal(audit.machine, host.machine);
    assert.equal(audit.mode, mode);
    assert.equal(audit.integrity, "ok");
    assert.equal(audit.digest, ledger(p, rows.slice(0, count)));
  }
  for (const [host, role] of [
    [a, "primary"],
    [b, "standby"],
  ]) {
    assert.equal(host.role, role);
    assert.equal(host.slot, r.slot);
    assert.equal(host.seal, r.seal);
    assert.equal(host.denied, 409);
    assert.equal(host.machine, host.reply.machine);
    assert.equal(host.machine, host.port.machine);
    assert.deepEqual(
      branch(
        { ...host.reply, events: host.events },
        host.commitment,
        p,
        plan,
        challenge(p, digest(r.run + role)),
      ),
      [],
    );
    check(host.audit, host, 0, role === "primary" ? "active" : "staged");
  }
  check(r.denied.before, b, 0, "staged");
  assert(r.wrongKey.refused && r.reissue.refused);
  check(r.wrongKey.before, b, 0, "staged");
  check(r.reissue.before, b, r.count, "active");
  assert.equal(r.reopened, digest(rows.slice(0, 41)));
  assert.equal(r.journal, digest(rows));
  for (const [receipt, host, lo, hi, from, to] of [
    [r.written, a, 0, 40, "active", "active"],
    [r.mirror, b, 0, 23, "staged", "staged"],
    [r.takeover, b, 23, limit, "staged", "active"],
    [r.final, b, limit, r.count, "active", "active"],
  ]) {
    check(receipt.before, host, lo, from);
    check(receipt.after, host, hi, to);
    assert.equal(receipt.inserted, hi - lo);
    if (to === "active") {
      assert.equal(receipt.duplicate, 0);
      assert.equal(receipt.conflict, 409);
      assert.deepEqual(
        receipt.reads,
        [...new Set([1, hi, Math.min(41, hi)])].map((i) =>
          expected(rows[i - 1], p),
        ),
      );
    }
  }
  return {
    count: r.count,
    mirrored: 23,
    unmirrored: 17,
    backlog: limit - 23,
    whileUnavailable: r.accepted.filter(([, t]) => t > ts[4] && t < ts[7])
      .length,
    removalToActiveMs: ts[7] - ts[3],
    confirmedToActiveMs: ts[7] - ts[4],
    runMs: ts[8],
  };
}
export function summary(cases) {
  unique(cases.map((r) => r.policy.id));
  unique(cases.map((r) => r.point));
  unique(cases.map((r) => r.draw.nonce));
  for (const key of ["machine", "disk", "network"])
    unique(cases.flatMap((r) => r.trials.map((t) => t[key])));
  const eligible = cases[0].trials.map((t, k) => ({
    name: t.name,
    passes: cases.filter((r) => !r.trials[k].reasons.length).length,
  }));
  return {
    cases: cases.length,
    restores: cases.reduce((sum, r) => sum + r.trials.length, 0),
    hiddenInputs: cases.length * 128,
    eligible,
    passed: cases.filter((r) => r.winner !== null).length,
    refused: cases.filter((r) => r.winner === null).map((r) => r.policy.id),
  };
}

import { learn } from "./learn.mjs";
import { redraw } from "./redraw.mjs";
export function verifyLearned(r, source) {
  const p = source.policy,
    f = issue(p);
  assert.equal(r.source, source.session);
  assert.deepEqual(r.policy, p);
  assert.notEqual(r.session, source.session);
  assert.notEqual(r.point, source.point);
  assert(
    r.cleaned &&
      r.seal.time > 0 &&
      r.seal.time <= r.draw.time &&
      r.totalMs > r.draw.time,
  );
  const learning = learn(source.inference.sets, f.records, f.manifest);
  assert.deepEqual(r.learning, learning);
  assert.deepEqual(r.seal, {
    session: r.session,
    fit: digest(learning),
    output: locked([learning.plan]),
    time: r.seal.time,
  });
  const exclusion = [
    ...challenge(p, source.draw.nonce),
    ...f.records,
    ...samples,
  ];
  assert.match(r.draw.nonce, /^[a-f0-9]{64}$/);
  const probes = redraw(r.draw.nonce, exclusion);
  assert.equal(digest(probes), r.draw.input);
  assert.deepEqual(
    r.reasons,
    branch(r.trial, r.origin.commitment, p, learning.plan, probes),
  );
  if (!r.reasons.length) {
    const { promotion: m, audit: a } = r;
    assert.equal(m.outcome, "promoted");
    assert.equal(m.route.machine, r.trial.machine);
    assert.equal(m.route.blocked, 409);
    assert.equal(m.route.confirmed.mode, "active");
    assert.equal(a.mode, "active");
    assert.equal(a.status, 200);
    assert.equal(a.machine, r.trial.machine);
    assert.equal(a.digest, r.trial.after.digest);
    assert.equal(a.integrity, "ok");
    assert.equal(a.count, 170000);
  } else assert(!r.promotion && !r.audit);
  return r;
}
