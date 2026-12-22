import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { batchSummary } from "../src/batchEvidence.ts";
import { verify } from "../src/evidence.ts";
import { receipts } from "../src/receipts.ts";
const proof = JSON.parse(
  readFileSync("evidence/qa/virtax-random.json", "utf8"),
);
verify(proof);
const { forks, invalid } = receipts(proof.record.events);
assert(!invalid && forks.length === 4);
const workers = ["championship/a", "championship/b", "e2e"].map((folder) => {
  const stats = batchSummary("evidence/" + folder);
  assert(stats, folder);
  return stats;
});
const payload = JSON.stringify({ proof, forks, workers }).replaceAll(
  "<",
  "\\u003c",
);
const html = readFileSync("demo/template.html", "utf8").replace(
  "__PAYLOAD__",
  () => payload,
);
const dest = "demo/index.html";
if (process.argv.includes("--check"))
  assert.equal(readFileSync(dest, "utf8"), html, "Rebuild the jury demo");
else writeFileSync(dest, html);
console.log(
  "Verified archive, four restores and three workers for offline demo",
);
