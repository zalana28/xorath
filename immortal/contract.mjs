import assert from "node:assert/strict";
import { digest, compile } from "./policy.mjs";
export const OLD = 169000,
  BASE = OLD + 1000;
export const profiles = [
  "Rounding drift",
  "Fee sign reversal",
  "Missing rebate",
  "Stale import",
  "Mixed corruption",
  "Code regression",
];
export const ms = (t) => Math.round((performance.now() - t) * 100) / 100;
export function input(id, seed) {
  const a = ((id * 7919 + seed * 127) % 999989) + 1;
  return [id, a, (id * 13 + seed) % Math.min(213, a + 1)];
}
export function price([id, a, r]) {
  const f = Math.trunc((a + 99) / 100);
  return [id, a, r, f, a + f - r];
}
const rows = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
export function probes(seed) {
  return [
    ...[1, 2, 49, 99, 100, 101, 199, 200, 201, 77777, 9999999].map((a, i) => [
      500001 + i,
      a,
      Math.min(a, i),
    ]),
    ...rows(53, (i) => input(510001 + i, seed)),
  ];
}
let legacy;
export function history() {
  if (!legacy)
    legacy = digest(
      rows(OLD, (k) =>
        [k + 1, ((k + 1) % 2000) + 400, 5, 7, ((k + 1) % 2000) + 402].join(","),
      ).join("|"),
    );
  return legacy;
}
export function state(entries) {
  return digest([history(), digest(entries)]);
}
export function fixture(seed) {
  const kind = (seed - 1) % 6;
  const released = rows(1000, (k) => price(input(OLD + k + 1, seed)));
  // An older fixed fee is still contractually valid on interleaved invoices.
  for (let i = 0; i < 1000; i += 11) {
    const v = released[i];
    v[3] = 3;
    v[4] = v[1] + 3 - v[2];
  }
  const stored = structuredClone(released);
  for (const [i, v] of stored.entries()) {
    if (i % 11 === 0 || kind === 5) continue;
    if (kind === 0) {
      v[3]--;
      v[4]--;
    }
    if (kind === 1) v[4] -= 2 * v[3];
    if (kind === 2) v[4] += v[2];
    if (kind === 3 && i % 3 === 1) {
      v[3] = 0;
      v[4] = v[1] - v[2];
    }
    if (kind === 4) {
      if (i % 2) v[3] += 4;
      else v[4]++;
    }
  }
  const fee = [
    "Math.floor(amount / 100)",
    "Math.ceil(amount / 100)",
    "Math.ceil(amount / 100)",
    "Math.ceil(amount / 100)",
    "Math.round(amount / 100)",
    "Math.ceil(amount / 1000)",
  ][kind];
  const total = [
    "amount + fee - rebate",
    "amount - fee - rebate",
    "amount + fee",
    "amount + fee - rebate",
    "amount - fee - rebate",
    "amount + fee + rebate",
  ][kind];
  return {
    released,
    stored,
    kind,
    code: compile([fee, total, "amount", "amount"]).code,
  };
}
export function diagnose(actual, reference, outputs, seed, modules, logs) {
  assert.equal(actual.length, reference.length);
  const ids = [],
    fields = [0, 0];
  for (const [i, row] of actual.entries()) {
    const ref = reference[i];
    assert.deepEqual(row.slice(0, 3), ref.slice(0, 3));
    if (row[3] !== ref[3] || row[4] !== ref[4]) ids.push(row[0]);
    for (let k = 0; k < 2; k++) fields[k] += Number(row[k + 3] !== ref[k + 3]);
  }
  const failed = failures(outputs, seed);
  const changes = modules.map(
    (m, i) =>
      m !==
      digest(
        compile([
          "Math.ceil(amount / 100)",
          "amount + fee - rebate",
          "amount",
          "amount",
        ]).code[["fee", "total"][i]],
      ),
  );
  return {
    ids,
    fields,
    failed,
    changes,
    logs,
    scope: [ids.length ? "data" : "", failed ? "code" : ""]
      .filter(Boolean)
      .join(" + "),
  };
}
export function failures(outputs, seed) {
  const target = probes(seed).map(price);
  assert.equal(outputs.length, target.length);
  return outputs.filter((v, i) => digest(v) !== digest(target[i])).length;
}
export function strategies(proposals) {
  const models = proposals.map(({ expressions }, i) => ({
    name: "Qwen " + String.fromCharCode(65 + i),
    ...compile(expressions),
  }));
  assert(
    new Set(models.map(({ code, sql }) => digest([code, sql]))).size >= 2,
    "Need different model outputs",
  );
  return [
    { name: "Restart" },
    { name: "Code only", code: models[0].code },
    { name: "SQL only", sql: models.at(-1).sql },
    ...models,
  ];
}
export function assess(r, original, desired, diag, seed) {
  const reasons = [];
  if (r.failure) reasons.push(r.failure);
  if (r.before.digest !== original || r.after.legacy !== history())
    reasons.push("Changed history or wrong origin");
  if (r.after.integrity !== "ok" || r.after.digest !== desired)
    reasons.push("Ledger differs from invoices");
  if (r.failed)
    reasons.push(r.failed + " of " + probes(seed).length + " failed canaries");
  if (r.changes.some((n, i) => n !== diag.fields[i]))
    reasons.push("Unexpected write count");
  return reasons;
}
export function elect(trials) {
  return (
    trials
      .filter((t) => !t.reasons.length)
      .sort(
        (a, b) =>
          a.changes.reduce((x, y) => x + y, 0) -
            b.changes.reduce((x, y) => x + y, 0) ||
          a.edits - b.edits ||
          a.finishedMs - b.finishedMs,
      )[0] ?? null
  );
}
