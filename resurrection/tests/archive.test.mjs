import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { authenticate, checkCohort } from "../judge.mjs";
import { digest } from "../decide.mjs";
const file = (p) => readFileSync(new URL("../" + p, import.meta.url));
const eight = (p) => JSON.parse(file("evidence/eight/" + p + ".json"));

test("tampered manifest is rejected", () => {
  const body = file("manifest.json");
  body[3] ^= 1;
  assert.throws(
    () =>
      authenticate(
        body,
        Buffer.from(file("manifest.sig").toString().trim(), "base64"),
        file("issuer.pem"),
      ),
    /signature/,
  );
});
test("same 66 rows and identical balance cannot pass without a conflict", () => {
  const r = eight("cohort"),
    j = eight("journal");
  const { winner } = checkCohort(r, j);
  const w = r.branches[winner.index].reply;
  const trap = r.branches.find(
    (b) =>
      b.vm !== winner.vm &&
      digest(b.reply.result.rows) === digest(w.result.rows),
  );
  assert(trap);
  assert.equal(trap.reply.result.rows.length, 66);
  assert.equal(trap.reply.result.trace[1].status, 200);
  assert.equal(w.result.trace[1].status, 409);
  w.result.trace[1].status = 200;
  w.receipt = digest(w.result);
  assert.throws(() => checkCohort(r, j));
});
test("replacing the journal's winner fails even when the replacement exists", () => {
  const r = eight("cohort"),
    j = eight("journal");
  const w = j.state.decision.winner;
  w.vm = r.branches.find((b) => b.vm !== w.vm).vm;
  assert.throws(() => checkCohort(r, j));
});

import { render } from "../export.mjs";
test("the standalone replay is exactly reproducible from the four archived runs", () => {
  assert.equal(render(), file("index.html").toString("utf8"));
});
