// Negative control. Deliberately stop the admitted writer after its first export.
// No failover is safe, even though one fully validated standby remains.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { journal } from "./journal.mjs";
import { digest } from "./decide.mjs";
import { connect } from "virtax";
const name = process.argv[2];
assert.match(name, /^[a-z][a-z0-9-]{0,40}$/);
const dir = "runs/" + name + "/";
assert(!existsSync(dir));
assert(
  process.env.FORKLINE_LAB === "isolated" &&
    process.env.FORKLINE_ALLOW_VIRTAX === "yes",
);
const read = (file) => JSON.parse(readFileSync(dir + file + ".json"));
function denied(args, extra = {}) {
  const r = spawnSync(process.execPath, ["run.mjs", ...args], {
    encoding: "utf8",
    env: { ...process.env, ...extra },
  });
  assert.equal(r.status, 1, r.stderr.slice(-350));
  assert.match(r.stderr, /writer already admitted; refusing stale standby/);
  return {
    command: args[0],
    status: r.status,
    reason: "writer already admitted; refusing stale standby",
  };
}
const initial = denied(["run", name, "4", "chaos"], { XR_STOP_AT: "written" });
const intent = read("intent");
const store = journal(intent.run);
const before = await store.read();
const retry = denied(["resume", name]);
const after = await store.read();
assert.equal(after.state.epoch, before.state.epoch + 1);
assert.equal(before.state.phase, "written");
assert.deepEqual(after.state, { ...before.state, epoch: after.state.epoch });
const { exported, admission, prune } = after.state;
assert.equal(exported.machine, admission);
assert.equal(exported.rows.length, 67);
assert.equal(digest(exported.rows), exported.digest);
const c = await connect();
try {
  const machines = await c.machine.list({ labels: { xorath: intent.run } });
  const status = machines.map((m) => ({ vm: m.id, phase: m.phase }));
  assert.equal(status.find((m) => m.vm === admission).phase, "stopped");
  assert.equal(status.find((m) => m.vm === prune.reserve).phase, "running");
  const port = await c.port.get(after.state.port.id);
  assert.equal(port.to.machine, admission);
  writeFileSync(
    dir + "refusal.json",
    JSON.stringify({
      initial,
      retry,
      before,
      after,
      status,
      target: port.to.machine,
    }) + "\n",
    { flush: true, mode: 0o600 },
  );
  console.log("PASS: two refusals, original ledger retained, no switch");
} finally {
  await c.close();
}
