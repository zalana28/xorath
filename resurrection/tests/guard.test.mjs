import { test } from "node:test";
import assert from "node:assert/strict";
import { exclusive, transitions, cuts } from "../broker.mjs";

test("only one broker can hold the local provider gate", async () => {
  await exclusive(
    async () =>
      await assert.rejects(
        exclusive(() => assert.fail()),
        { code: "EADDRINUSE" },
      ),
  );
  await exclusive(async () => true);
});
test("each pre-acknowledgement gap has a controller crash", () => {
  for (const [phase, [op, next]] of Object.entries(transitions)) {
    assert(
      cuts.includes(phase) &&
        cuts.includes(op + ":effect") &&
        cuts.includes(next),
    );
  }
});
