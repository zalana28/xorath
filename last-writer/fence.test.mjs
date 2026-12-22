import { generateKeyPairSync } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { certify, permitted, ledger, payment } from "./fence.mjs";
import { policies } from "./judge.mjs";
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const job = { run: "s1", role: "standby", publicKey, from: "sun", to: "moon" };
const fact = {
  v: 1,
  epoch: 2,
  run: "s1",
  from: "sun",
  to: "moon",
  primary: "absent",
  standby: "running",
  removal: "confirmed",
  digest: "root",
  limit: 44,
};
const cert = certify(fact, privateKey);
test("proof bound to standby, experiment and epoch", () => {
  assert(permitted(job, cert));
  assert(!permitted({ ...job, role: "primary" }, cert));
  assert(
    !permitted(
      { ...job, publicKey: generateKeyPairSync("ed25519").publicKey },
      cert,
    ),
  );
  assert(!permitted(job));
});
for (const k of Object.keys(fact))
  test("reject altered promotion field " + k, () => {
    assert(!permitted(job, { ...cert, [k]: "changed" }));
  });
test("do not issue when the primary may be alive", () => {
  for (const state of ["running", "unreachable", "hibernated", undefined])
    assert.throws(() => certify({ ...fact, primary: state }, privateKey));
  assert.throws(() => certify({ ...fact, removal: "timeout" }, privateKey));
  assert.throws(() => certify({ ...fact, to: fact.from }, privateKey));
});
test("payment history rejects a gap, duplicate or reorder", () => {
  const a = payment(170001),
    b = payment(170002);
  assert(ledger(policies[1], [a, b]));
  for (const rows of [[b], [a, a], [b, a]])
    assert.throws(() => ledger(policies[1], rows));
});
