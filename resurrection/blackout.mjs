// Outer watchdog for the demo. Terminate ONLY the new process group created
// here, after observing the actual etcd claim. No SDK handle survives this cut.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { readFileSync, writeFileSync } from "node:fs";
import { journal } from "./journal.mjs";
import assert from "node:assert/strict";

const name = process.argv[2];
assert.match(name, /^[a-z][a-z0-9-]{0,40}$/);
assert.equal(process.platform, "linux");
assert.equal(process.env.FORKLINE_LAB, "isolated");
const run = (...args) =>
  spawn(process.execPath, ["run.mjs", ...args], {
    detached: true,
    stdio: ["ignore", "pipe", "inherit"],
  });
const path = "runs/" + name + "/";
const victim = run("run", name, "2", "race", "normal");
const death = once(victim, "exit");
const lines = createInterface({ input: victim.stdout });
let claim;
for await (const line of lines) {
  const msg = JSON.parse(line);
  if (!claim && msg.kind === "record" && msg.phase === "chosen") {
    claim = msg;
    assert(victim.pid > 1 && victim.exitCode === null);
    process.kill(-victim.pid, "SIGKILL");
  }
  console.log(line);
}
const [code, signal] = await death;
assert.equal(signal, "SIGKILL");
const { run: id } = JSON.parse(readFileSync(path + "intent.json"));
const before = await journal(id).read();
assert.equal(before.rev, claim.rev);
assert.equal(before.state.phase, "chosen");
const lostAt = Date.now();
const port = Number(process.env.XR_UPSTREAM || 31416);
const ingress = await fetch("http://127.0.0.1:" + port + "/health", {
  signal: AbortSignal.timeout(1200),
}).then(
  (r) => r.status,
  (e) => e.cause?.code || e.name,
);
assert.notEqual(ingress, 200);
const replacement = run("resume", name);
const finished = once(replacement, "exit");
replacement.stdout.pipe(process.stdout, { end: false });
const [exit] = await finished;
assert.equal(exit, 0);
const after = await journal(id).read();
assert.equal(after.state.phase, "serving");
assert.deepEqual(after.state.decision, before.state.decision);
const restored = {
  pid: victim.pid,
  signal,
  code,
  replacement: replacement.pid,
  claim,
  lostAt,
  ingress,
  recoveredAt: Date.now(),
  before,
  after,
};
writeFileSync(path + "watchdog.json", JSON.stringify(restored) + "\n", {
  flag: "wx",
  mode: 0o600,
  flush: true,
});
console.log(
  JSON.stringify({
    kind: "watchdog",
    pid: victim.pid,
    replacement: replacement.pid,
    signal,
    ingress,
    ms: restored.recoveredAt - lostAt,
  }),
);
