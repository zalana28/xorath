import { cluster, withImage } from "./infra.mjs";
import { schema, digest } from "./policy.mjs";
import { plans, explain } from "./plans.mjs";
import { BASE, oracle, input } from "./data.mjs";
import { transfer } from "./cutover.mjs";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const seed = 21;
const original = oracle(seed, BASE),
  next = oracle(seed, BASE + 1);
const strategies = await plans("evidence/model");
const receipt = { seed, original, next };
await withImage(async (base) => {
  const x = await cluster(base);
  try {
    const { vm } = await x.boot();
    const token = randomUUID();
    const { reply } = await x.rpc(vm, "seed", {
      machine: vm.id,
      seed,
      token,
      schema,
    });
    await x.rpc(vm, "fence");
    const p = await x.capture(vm);
    receipt.source = vm.id;
    receipt.point = p.id;
    async function stage(s) {
      const { vm } = await x.open(p);
      const { reply: r } = await x.rpc(vm, "trial", { machine: vm.id, ...s });
      assert.equal(digest(r.memory), reply.commitment);
      assert.deepEqual(explain(r, original), []);
      const token = randomUUID();
      await x.rpc(vm, "stage", { token, digest: original });
      return { vm, token };
    }
    const trials = await Promise.allSettled(strategies.slice(4).map(stage));
    for (const t of trials) if (t.status === "rejected") throw t.reason;
    const [current, stale] = trials.map((t) => t.value);
    receipt.current = current.vm.id;
    receipt.stale = stale.vm.id;
    await x.route(current.vm);
    await x.ready(current.vm, current.token);
    await x.rpc(current.vm, "activate", { digest: original });
    const append = () =>
      x.request("/payments", current.token, {
        machine: current.vm.id,
        rows: [input(BASE + 1, seed)],
      });
    receipt.write = await append();
    assert.equal(receipt.write.inserted, 1);
    receipt.handoff = await transfer(x, current, stale, next);
    assert.equal(receipt.handoff.rolledBack, true);
    assert.equal(
      receipt.handoff.events.find((e) => e.name === "rejected").reason,
      "Stale ledger",
    );
    receipt.retry = await append();
    assert.equal(receipt.retry.inserted, 0);
    receipt.final = await x.request("/audit", current.token);
    assert.equal(receipt.final.digest, next);
    assert.equal(receipt.final.machine, current.vm.id);
    assert.equal((await x.rpc(stale.vm, "ping")).reply.mode, "staged");
    console.log("Stale branch refused, original writer restored");
  } finally {
    try {
      receipt.cleaned = await x.clear();
    } finally {
      await x.c.close();
    }
  }
});
writeFileSync(process.argv[2], JSON.stringify(receipt, null, 2), {
  flag: "wx",
});
