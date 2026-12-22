import { batchSummary } from "../src/batchEvidence.ts";
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { verify, seal } from "../src/evidence.ts";
import { SHA } from "../src/engine.ts";
const dir = "evidence/e2e/";
for (const name of readdirSync(dir).filter((f) =>
  /^(e2e|generated|batch)-.*\.json$/.test(f),
)) {
  const proof = JSON.parse(readFileSync(dir + name, "utf8"));
  const { record } = proof;
  assert.equal(proof.sha256, seal(record).sha256, "Digest mismatch " + name);
  assert.equal(record.dataset, SHA.input);
  assert.equal(record.platform, "virtax");
  assert.equal(record.events.at(-2).what, "Inventory empty");
  console.log("Verified", name, record.id);
}
for (const folder of ["evidence/", "evidence/qa/"]) {
  for (const name of readdirSync(folder).filter((f) =>
    /^virtax-.*\.json$/.test(f),
  )) {
    verify(JSON.parse(readFileSync(folder + name, "utf8")));
  }
}
for (const folder of [
  "evidence/e2e",
  "evidence/championship/a",
  "evidence/championship/b",
])
  assert(
    batchSummary(folder),
    "Missing completed scheduling campaigns in " + folder,
  );
console.log("PASS evidence digests and original archive checks");

const live = "evidence/championship/live/";
const proof = JSON.parse(readFileSync(live + "proof.json", "utf8"));
verify(proof);
const { events, platform, result, controller } = proof.record;
assert.equal(platform, "virtax");
assert.equal(result.answers.index, 731042);
assert.equal(result.answers.delta, 37);
const observed = JSON.parse(readFileSync(live + "observed.json", "utf8"));
assert.deepEqual(
  observed.map((x: any) => x.count),
  [0, 1, 2, 3, 4],
);
const restored = events.filter(
  (event: any) =>
    event.what === "Fork ready" && event.partial === result.checkpoint.checksum,
);
assert.equal(restored.length, 4);
for (const [i, vm] of restored.entries()) {
  const note = observed[i + 1].note;
  assert(note.includes("Live · " + (i + 1) + " of 4 P50 restores confirmed"));
  assert(
    note.includes(
      result.branches[i].id +
        " · " +
        vm.machine.slice(0, 8) +
        " · " +
        (vm.readyMs / 1000).toFixed(2) +
        " s",
    ),
  );
}
for (const kind of ["machines", "points", "networks", "disks"])
  assert(
    readFileSync(live + "inventory.txt", "utf8").includes("No " + kind + "."),
  );
assert.equal(
  controller.lock,
  JSON.parse(
    readFileSync("evidence/championship/a/batch-pooled-1.json", "utf8"),
  ).record.controller.lock,
);
console.log("PASS four browser observations matched to live restore receipts");
