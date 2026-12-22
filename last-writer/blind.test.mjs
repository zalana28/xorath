import test from "node:test";
import assert from "node:assert/strict";
import {
  policies,
  issue,
  expected,
  diagnose,
  challenge,
  finalRows,
  samples,
  choose,
} from "./judge.mjs";
import { prompt } from "./plans.mjs";
import { digest } from "../immortal/policy.mjs";
for (const p of policies)
  test(p.name + " detects only changed invoices and separates holdouts", () => {
    const { manifest, records, code } = issue(p);
    const original = finalRows(p);
    assert.deepEqual(
      diagnose(records, manifest),
      records
        .filter((r, i) => r.some((x, j) => x !== original[i][j]))
        .map((r) => r[0]),
    );
    assert.deepEqual(diagnose(original, manifest), []);
    assert(manifest.every((m, i) => digest(original[i]) === m.hash));
    records[manifest.findIndex((m) => m.legacy)][3]++;
    assert.throws(() => diagnose(records, manifest), /Protected/);
    const secret = challenge(p, "a".repeat(64));
    assert.equal(new Set(secret.map((r) => r[1])).size, 128);
    const query = prompt(
      { terms: p, code, failures: samples, hidden: secret },
      0,
      0,
    );
    for (const [id, a] of secret) {
      assert(!query.includes(String(id)));
      assert(!samples.some((r) => r[1] === a));
      assert.equal(expected([id, a, 1], p)[3], Math[p.mode](a / p.unit));
    }
    assert.notDeepEqual(secret, challenge(p, "b".repeat(64)));
  });
test("no valid branch leaves no writer", () =>
  assert.equal(choose([{ reasons: ["wrong"] }]), null));
