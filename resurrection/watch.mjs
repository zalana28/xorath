// The watchdog owns only its child. A conflicting broker is never terminated.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { appendFileSync, existsSync } from "node:fs";
import assert from "node:assert/strict";
const [name, count = "4", scenario = "chaos", mode = "normal"] =
  process.argv.slice(2);
assert.match(name, /^[a-z][a-z0-9-]{0,40}$/);
const dir = "runs/" + name + "/";
let resume = existsSync(dir + "intent.json");
for (let attempt = 0; ; attempt++) {
  const args = resume ? ["resume", name] : ["run", name, count, scenario, mode];
  const env = { ...process.env };
  if (resume) {
    delete env.XR_STOP_AT;
    delete env.XR_KILL_AT;
    delete env.XR_CONTROLLER_AT;
    delete env.XR_PAUSE_AT;
  }
  const child = spawn(process.execPath, ["run.mjs", ...args], {
    stdio: "inherit",
    env,
  });
  const [code, signal] = await once(child, "exit");
  if (existsSync(dir + "intent.json"))
    appendFileSync(
      dir + "watch.jsonl",
      JSON.stringify({
        attempt,
        operation: args[0],
        pid: child.pid,
        ts: Date.now(),
        code,
        signal,
      }) + "\n",
      { flush: true, mode: 0o600 },
    );
  if (code === 0) break;
  assert(
    attempt < 5 && existsSync(dir + "intent.json"),
    "cannot recover before intent or after retry budget",
  );
  resume = true;
  await delay(Math.min(300 * 2 ** attempt, 4000));
}
