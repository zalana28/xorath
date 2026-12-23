import { test } from "node:test";
import assert from "node:assert/strict";
import { value, decide, select, families } from "./contracts.mjs";
import { quote, service } from "./reference.mjs";
for (const family of families)
  for (let secret = 0; secret < 4; secret++) {
    test(family + " " + secret + " one answer or abstention", () => {
      const policy = { family, secret };
      const samples = Array.from({ length: 16 }, (_, i) => 1000 + i * 100);
      const plan = decide(
        family,
        samples.map((x) => [x, quote(policy, x)]),
        "not an integer",
      );
      const ask = service(policy);
      assert.equal(select(plan, ask(plan.question)), secret);
      assert.throws(() => ask(plan.question));
      assert.equal(select(plan, null), null);
      assert.equal(select(plan, -1), null);
      for (const x of [1, 49, 50, 100, 49999, 50000, 50001, 90000])
        assert.equal(value(family, secret, x), quote(policy, x));
    });
  }
