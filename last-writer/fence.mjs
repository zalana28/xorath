import { sign, verify } from "node:crypto";
import assert from "node:assert/strict";
import { input, state } from "../immortal/contract.mjs";
import { finalRows, expected } from "./judge.mjs";
export const payment = (id) => input(id, 77);
export function ledger(p, rows) {
  rows.forEach((r, i) => assert.deepEqual(r, payment(170001 + i)));
  return state([...finalRows(p), ...rows.map((row) => expected(row, p))]);
}
export function certify(fact, key) {
  assert(fact.v === 1 && fact.epoch === 2);
  assert.equal(fact.primary, "absent");
  assert.equal(fact.standby, "running");
  assert.equal(fact.removal, "confirmed");
  assert.notEqual(fact.from, fact.to);
  assert(fact.from && fact.to && fact.run && fact.digest && fact.limit > 40);
  return {
    ...fact,
    signature: sign(null, Buffer.from(JSON.stringify(fact)), key).toString(
      "base64",
    ),
  };
}
export function permitted(job, ticket) {
  if (!ticket || job.role !== "standby") return false;
  const { signature, ...body } = ticket;
  return (
    body.v === 1 &&
    body.epoch === 2 &&
    body.run === job.run &&
    body.from === job.from &&
    body.to === job.to &&
    body.primary === "absent" &&
    body.standby === "running" &&
    body.removal === "confirmed" &&
    body.limit > 40 &&
    typeof signature === "string" &&
    verify(
      null,
      Buffer.from(JSON.stringify(body)),
      job.publicKey,
      Buffer.from(signature, "base64"),
    )
  );
}
