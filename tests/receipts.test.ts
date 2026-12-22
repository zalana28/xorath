import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { receipts } from "../src/receipts.ts";
const events = JSON.parse(
  readFileSync("evidence/qa/virtax-random.json", "utf8"),
).record.events;
test("Only a matching P50 hook and restore advance the live map", () => {
  const seen = new Set([0]);
  for (let n = 1; n <= events.length; n++) {
    const part = events.slice(0, n);
    const r = receipts(part);
    assert(!r.invalid);
    assert.equal(
      r.forks.length,
      part.filter((e: any) => e.what === "Fork ready" && e.partial).length,
    );
    seen.add(r.forks.length);
  }
  assert.deepEqual([...seen], [0, 1, 2, 3, 4]);
  assert.equal(receipts([...events, ...events]).forks.length, 4);
});
test("Missing guest confirmation blocks the branch mapping", () => {
  const altered = events.filter(
    (e: any) => !(e.hook === "after-start-from-point" && e.stage === "P50"),
  );
  const r = receipts(altered);
  assert(r.invalid);
  assert.equal(r.forks.length, 0);
});
test("Archived replay uses restore hooks and disk identities independently of prefix hash logging", () => {
  const original = JSON.parse(
    readFileSync("evidence/virtax-challenge.json", "utf8"),
  ).record.events;
  const view = receipts(original);
  assert(!view.invalid);
  assert.equal(view.forks.length, 4);
  assert.equal(new Set(view.forks.map((f) => f.disk)).size, 4);
  assert(
    receipts(
      original.map((e: any) =>
        e.what === "Fork ready" ? { ...e, disk: null } : e,
      ),
    ).invalid,
  );
});
