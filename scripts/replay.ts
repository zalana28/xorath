import { withPlatform, workspace, challenge } from "../src/engine.ts";
import { readFileSync } from "node:fs";
import { verify } from "../src/evidence.ts";
import assert from "node:assert/strict";
const file = process.argv[2] || "evidence/virtax-challenge.json";
const proof = JSON.parse(readFileSync(file, "utf8"));
verify(proof);
const original = proof.record.result;
assert.equal(original.kind, "challenge");
const { index, delta } = original.answers;
const ctx = {
  dir: workspace(),
  signal: AbortSignal.timeout(30000),
  notify: () => {},
};
const result = await withPlatform(ctx, "local", (p) =>
  challenge(ctx, p, { index, delta }),
);
assert.deepEqual(result.answers, original.answers);
assert.deepEqual(
  result.branches.map((b) => b.checksum),
  original.branches.map((b: any) => b.checksum),
);
assert.equal(result.checkpoint.checksum, original.checkpoint.checksum);
console.log(
  "Matched saved trace and four output digests using fresh local processes",
  index,
  delta,
);
