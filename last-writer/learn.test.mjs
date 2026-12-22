import { test } from "node:test";
import assert from "node:assert/strict";
import { globSync } from "node:fs";
import { learn } from "./learn.mjs";
import { json, verifyRace, summary } from "./audit.mjs";
import { issue } from "./judge.mjs";
const races = globSync([
  "evidence/sun/race-*.json",
  "evidence/moon/race-*.json",
]).map((f) => json(f));
test("retain every outcome including the refusal", () => {
  const s = summary(races.map(verifyRace));
  assert.equal(s.restores, 42);
  assert.deepEqual(s.refused, [4]);
  assert.deepEqual(
    s.eligible.map((t) => t.passes),
    [0, 1, 0, 2, 0, 0, 5],
  );
});
for (const r of races)
  test("trusted samples only / " + r.policy.id, () => {
    const { records, manifest } = issue(r.policy);
    const fit = () => learn(r.inference.sets, records, manifest);
    const learnt = fit();
    assert.equal(learnt.examples.length, 16);
    assert(learnt.examples.every(([id]) => !r.damaged.includes(id)));
    assert.equal(learnt.tried.filter((t) => t.mismatches === 0).length, 1);
    assert.throws(() => learn([], records, manifest), /Ambiguous/);
    for (const m of manifest) m.hash = "invalid";
    assert.throws(fit, /Insufficient/);
  });
