import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { compile, digest, moduleText } from "../immortal/policy.mjs";
import { state, input } from "../immortal/contract.mjs";
export const policies = [
  [100, "ceil", "Started dollars"],
  [50, "ceil", "Half-dollar blocks"],
  [200, "floor", "Completed blocks"],
  [80, "round", "Nearest block"],
  [125, "ceil", "Wholesale"],
  [40, "floor", "Micro batch"],
].map(([unit, mode, name], k) => ({ id: k + 1, unit, mode, name }));
// Integer reference implementation, only the issuer and the evaluator need this.
export function expected([id, amount, rebate], p) {
  const bias =
    p.mode === "ceil"
      ? p.unit - 1
      : p.mode === "round"
        ? Math.floor(p.unit / 2)
        : 0;
  const fee = Number((BigInt(amount) + BigInt(bias)) / BigInt(p.unit));
  return [id, amount, rebate, fee, amount + fee - rebate];
}
export function issue(p) {
  const records = [],
    manifest = [];
  for (let i = 0; i < 1000; i++) {
    const row = expected(input(169001 + i, p.id + 100), p);
    const legacy = (i + p.id) % 13 === 0;
    if (legacy) {
      row[3] = 3;
      row[4] = row[1] + 3 - row[2];
    }
    manifest.push({ id: row[0], legacy, hash: digest(row) });
    if (!legacy && (i + p.id) % 5 !== 0) {
      if (i % 3 !== 0) row[3] += p.id + 2;
      if (i % 3 !== 1) row[4] += p.id + 1;
    }
    records.push(row);
  }
  const code = {
    fee: moduleText(0, "Math.floor(amount / 1000)"),
    total: moduleText(1, "amount - fee - rebate"),
  };
  return { records, manifest, code };
}
export function diagnose(records, manifest) {
  assert.equal(records.length, 1000);
  assert.equal(manifest.length, records.length);
  const ids = [];
  for (const [i, row] of records.entries()) {
    const m = manifest[i];
    assert.equal(m.id, i + 169001);
    assert.equal(row[0], m.id);
    if (digest(row) !== m.hash) {
      assert(!m.legacy, "Protected invoice mismatch");
      ids.push(m.id);
    }
  }
  return ids;
}
export const samples = [
  [310001, 7, 1],
  [310002, 393, 11],
  [310003, 1107, 4],
];
export function challenge(p, nonce) {
  assert.match(nonce, /^[a-f0-9]{64}$/);
  const amounts = new Set(samples.map((row) => row[1]));
  const rows = [];
  for (let i = 0; rows.length < 128; i++) {
    const b = createHash("sha256")
      .update(nonce + "." + i)
      .digest();
    const a =
      i < 24
        ? (1 + Math.floor(i / 6)) * p.unit +
          [
            -1,
            0,
            1,
            Math.floor(p.unit / 2) - 1,
            Math.floor(p.unit / 2),
            Math.floor(p.unit / 2) + 1,
          ][i % 6]
        : 1 + (b.readUInt32BE() % 9999999);
    if (amounts.has(a)) continue;
    rows.push([
      510001 + rows.length,
      a,
      b.readUInt32BE(4) % Math.min(517, a + 1),
    ]);
    amounts.add(a);
  }
  return rows;
}
export function finalRows(p) {
  const { records, manifest } = issue(p);
  return records.map((row, i) => (manifest[i].legacy ? row : expected(row, p)));
}
export function assess(t, p, probes) {
  const reasons = [];
  if (t.failure) reasons.push("Execution failed");
  if (t.after.digest !== state(finalRows(p))) reasons.push("Ledger mismatch");
  if (t.after.integrity !== "ok" || t.after.count !== 170000)
    reasons.push("Database integrity");
  if (
    digest(t.observed ?? []) !== digest(probes.map((row) => expected(row, p)))
  )
    reasons.push("Hidden probes");
  return reasons;
}
export function choose(trials) {
  const eligible = trials.filter((t) => !t.reasons.length);
  return (
    eligible.sort(
      (a, b) =>
        a.changes.reduce((s, n) => s + n, 0) -
          b.changes.reduce((s, n) => s + n, 0) || a.slot - b.slot,
    )[0]?.slot ?? null
  );
}
export function locked(proposals) {
  return digest(
    proposals.map(({ name, code, sql }) => [name, code ?? null, sql ?? null]),
  );
}
