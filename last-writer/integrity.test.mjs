import test from "node:test";
import assert from "node:assert/strict";
import { globSync } from "node:fs";
import { json, verifyLoss, verifyRace, verifyLearned } from "./audit.mjs";
import { signature } from "./verify.mjs";
const original = json(globSync("evidence/moon/race-2-*.json")[0]),
  loss = json("evidence/loss.json");
const follow = json("evidence/moon/learned-2.json");
test("verify operator signature", () => signature());
test("full handoff transcript, including refusal and client readback", () => {
  const result = verifyLoss(loss, original);
  assert.equal(result.count, 99);
  assert.equal(result.mirrored, 23);
  assert.equal(result.unmirrored, 17);
  assert.equal(result.confirmedToActiveMs, 4798);
});
for (const [name, mutate] of Object.entries({
  "missing client ID": (r) => r.accepted.splice(40, 1),
  "duplicate acceptance": (r) => (r.accepted[41][0] = 170041),
  "host mismatch": (r) => (r.to = r.from),
  "premature promotion": (r) => (r.timeline[6].time = 100),
  "changed certificate": (r) => r.ticket.limit++,
  "wrong journal after restart": (r) => (r.reopened = "changed"),
  "incomplete replica": (r) => r.mirror.after.count--,
  "second activation": (r) => (r.reissue.refused = false),
  "lost tail": (r) => (r.final.after.digest = r.takeover.after.digest),
  "wrong invoice value": (r) => r.final.reads[2][4]++,
  "accepted conflict": (r) => (r.final.conflict = 200),
  "duplicate insertion": (r) => (r.final.duplicate = 1),
  "missing cleanup": (r) => (r.cleaned = false),
}))
  test("reject " + name, () => {
    const changed = structuredClone(loss);
    mutate(changed);
    assert.throws(() => verifyLoss(changed, original));
  });
for (const [name, mutate] of Object.entries({
  "earlier holdout": (r) => (r.draw.time = 0),
  "model input changed": (r) => (r.inference.attempts[0].question += "answer"),
  "missing prompt": (r) => r.inference.attempts.shift(),
  "replaced candidate": (r) => (r.inference.sets[1][0] = "amount"),
  "winner swapped": (r) => (r.winner = 1),
  "wrong disk": (r) => (r.trials[1].disk = r.trials[0].disk),
  "changed invoice scope": (r) => r.damaged.pop(),
  "probe mismatch": (r) => r.trials[6].observed[0][3]++,
  "restored memory": (r) => (r.trials[6].memory = "other"),
}))
  test("reject " + name, () => {
    const changed = structuredClone(original);
    mutate(changed);
    assert.throws(() => verifyRace(changed));
  });
for (const [name, mutate] of Object.entries({
  "unverified training example": (r) => r.learning.examples[0][3]++,
  "test source substitution": (r) => (r.draw.nonce = original.draw.nonce),
  "promotion forbidden": (r) => (r.promotion.route.blocked = 200),
  "wrong active machine": (r) => (r.audit.machine = r.origin.machine),
  "missing integrity": (r) => (r.audit.integrity = "unknown"),
}))
  test("reject " + name, () => {
    const changed = structuredClone(follow);
    mutate(changed);
    assert.throws(() => verifyLearned(changed, original));
  });
import { load } from "./verify.mjs";
import { verifyProspective } from "./audit.mjs";
test("the complete signed release reconciles all cohorts", () => {
  const { report: r } = load();
  assert.deepEqual([r.points, r.restores, r.refit.passed], [17, 62, 6]);
  assert.deepEqual(
    r.prospective.eligible.map((s) => s.passes),
    [0, 0, 2, 3],
  );
});
test("reject post-hoc changes to a prospective rate", () => {
  const file = globSync("evidence/prospective/race-7-*.json")[0];
  const rates = json("evidence/prospective/policies.json");
  verifyProspective(json(file), rates);
  rates[0].unit++;
  assert.throws(() => verifyProspective(json(file), rates));
});
test("hold out all follow-up test amounts from training and original probes", () => {
  const { cases } = load();
  for (const { race, follow } of cases) {
    const seen = new Set(
      [
        ...race.trials[0].observed,
        ...race.observed.failures,
        ...follow.learning.examples,
      ].map((r) => r[1]),
    );
    for (const row of follow.trial.observed) assert(!seen.has(row[1]));
  }
});
