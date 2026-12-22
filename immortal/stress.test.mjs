import test from "node:test";
import assert from "node:assert/strict";
import { classify } from "./discovery.mjs";
import { extract, statement } from "./policy.mjs";
import { stress, check, model } from "./audit.mjs";
const valid = {
  "active/staged/source": "start",
  "staged/staged/source": "resume-before-route",
  "staged/staged/target": "resume-after-route",
  "staged/active/target": "confirm-active",
};
for (const from of ["active", "staged", "fenced"])
  for (const to of ["active", "staged", "fenced"])
    for (const route of ["source", "target", "unknown"]) {
      const key = [from, to, route].join("/");
      test("controller observes " + key, () => {
        if (valid[key]) assert.equal(classify(from, to, route), valid[key]);
        else assert.throws(() => classify(from, to, route), /Unsafe writer/);
      });
    }
test("backticks around a SQL assignment are removed before parsing", () => {
  const expr = extract(3, "`total = amount + fee - rebate`");
  assert.equal(expr, "amount + fee - rebate");
  assert.match(statement(1, expr), /WHERE id/);
  assert.throws(() => statement(1, extract(3, "`total = x WHERE 1`")));
});
for (const name of ["fresh", "outside"])
  test("four controller deaths and independent confirmation / " + name, () => {
    const r = stress(name);
    assert.equal(r.controller.faults.length, 4);
    const plans = model("evidence/stress/" + name + "/model");
    for (const mutate of [
      (v) => (v.controller.discoveries[1].from = "active"),
      (v) => v.controller.exits.pop(),
      (v) => (v.controller.decision.route.machine = v.source.machine),
      (v) => v.controller.decision.count--,
    ]) {
      const copy = structuredClone(r);
      mutate(copy);
      assert.throws(() => check(copy, plans));
    }
  });
