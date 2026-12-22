import { fork } from "node:child_process";
import { once } from "node:events";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { cluster, scope, withImage, reconcile } from "./infra.mjs";
import { journal, lease } from "./gateway.mjs";
import { schema, digest } from "./policy.mjs";
import { fixture, BASE, input, elect } from "./contract.mjs";
import assert from "node:assert/strict";
const [dir, op] = process.argv.slice(2);
assert(dir?.startsWith("runs/") && process.env.FORKLINE_LAB === "isolated");
const read = (f) => JSON.parse(readFileSync(f));
const save = (file, data) =>
  writeFileSync(dir + "/" + file, JSON.stringify(data), {
    mode: 0o600,
    flush: true,
  });
if (op === "orphan") {
  await withImage(dir, async (base) => {
    const f = fixture(1),
      session = scope(dir + "/session"),
      x = await cluster(base, session, f.code);
    const { vm, network } = await x.boot();
    await x.rpc(vm, "seed", {
      machine: vm.id,
      rows: f.stored,
      token: randomUUID(),
      schema,
    });
    const port = await x.route(vm);
    await x.rpc(vm, "fence");
    const p = await x.capture(vm);
    const copies = await x.c.disk.list({ labels: { immortal: session } });
    assert(copies.length > 0);
    save("allocated.json", {
      session,
      network,
      machine: vm.id,
      port,
      point: p.id,
      disks: copies.map((d) => d.id),
    });
    process.kill(process.pid, "SIGKILL");
  });
} else {
  mkdirSync(dir, { mode: 0o700 });
  const lock = lease(dir + "/drill.lock");
  try {
    const victim = fork("./drill.mjs", [dir, "orphan"]);
    const exit = await once(victim, "exit");
    assert.deepEqual(exit, [null, "SIGKILL"]);
    const allocated = read(dir + "/allocated.json");
    await reconcile(dir);
    assert(!existsSync(dir + "/session") && !existsSync(dir + "/base"));
    console.log("Recovered orphan scope", allocated.session);
    // Use two recorded, deliberately faulty model proposals for the negative control.
    const { proposals } = read("evidence/a/model/patch.json");
    save("patch.json", { proposals: [proposals[0], proposals[2]] });
    const negative = fork("./live.mjs", [dir, dir, "1", "31"]);
    const rejected = await once(negative, "exit");
    assert.deepEqual(rejected, [1, null]);
    assert(!existsSync(dir + "/session") && !existsSync(dir + "/base"));
    const r = read(dir + "/refused.json");
    assert.equal(r.trials.length, 5);
    assert.equal(elect(r.trials), null);
    assert.equal(r.original, r.source.machine);
    const persisted = journal(dir + "/" + r.session + "/queue.sqlite");
    try {
      const rows = persisted.rows();
      assert.equal(digest(rows), r.queueDigest);
      assert.deepEqual(
        rows,
        Array.from({ length: r.gateway.accepted }, (_, i) =>
          input(BASE + i + 1, 31),
        ),
      );
      save("drill.json", {
        exit,
        allocated,
        reconciled: true,
        rejected,
        pending: rows.length,
        unchanged: r.original,
        session: r.session,
      });
      console.log(
        "PASS refuse all, no backend activated, pending",
        rows.length,
      );
    } finally {
      persisted.close();
    }
  } finally {
    lock();
  }
}
