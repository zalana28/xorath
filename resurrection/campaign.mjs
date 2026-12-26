// Run only inside a newly provisioned private lab. No targets supplied by a client.
import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  appendFileSync,
  mkdirSync,
} from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { resolve } from "node:path";
import { cuts } from "./broker.mjs";

assert(
  process.env.FORKLINE_LAB === "isolated" &&
    process.env.FORKLINE_ALLOW_VIRTAX === "yes",
);
const suffix = process.argv[2];
assert.match(suffix, /^[a-z][a-z0-9]{0,12}$/);
const root = "runs/" + suffix;
mkdirSync(root, { recursive: true, mode: 0o700 });
const plan = root + "/plan.json";
const load = (file) => JSON.parse(readFileSync(file));
const save = (file, data) =>
  writeFileSync(file, JSON.stringify(data) + "\n", {
    flush: true,
    mode: 0o600,
  });
const ranges = {
  winner: ["chosen", "published", "routed", "pruned"],
  broker: ["captured", "restart", ...cuts, "admission"],
  controller: cuts,
  etcd: cuts.slice(0, -1),
};
if (!existsSync(plan)) {
  const trials = [];
  for (const [target, choices] of Object.entries(ranges)) {
    const pool = [];
    for (let i = 0; i < 5; i++) {
      if (!pool.length) pool.push(...choices);
      const [cut] = pool.splice(randomInt(pool.length), 1);
      trials.push({ name: suffix + "-" + trials.length, target, cut });
    }
  }
  save(plan, trials);
}
const list = load(plan);
const limit = Number(process.argv[3] || 20);
assert(Number.isInteger(limit) && limit >= 1 && limit <= 20);
const addr = "http://127.0.0.1:";
async function member(dir) {
  const child = spawn(
    "../etcd",
    [
      "--name",
      "drill",
      "--data-dir",
      resolve(dir),
      "--listen-client-urls",
      addr + "22379",
      "--advertise-client-urls",
      addr + "22379",
      "--listen-peer-urls",
      addr + "22380",
      "--initial-advertise-peer-urls",
      addr + "22380",
      "--initial-cluster",
      "drill=" + addr + "22380",
    ],
    { stdio: "ignore" },
  );
  const exit = once(child, "exit");
  for (let i = 0; i < 100; i++) {
    assert(child.exitCode === null, "dedicated etcd failed");
    try {
      if (
        (
          await (
            await fetch(addr + "22379/health", {
              signal: AbortSignal.timeout(350),
            })
          ).json()
        ).health === "true"
      )
        return {
          pid: child.pid,
          stop: async (signal) => {
            assert(child.kill(signal));
            return exit;
          },
        };
    } catch {}
    await delay(100);
  }
  child.kill("SIGTERM");
  throw Error("dedicated etcd not ready");
}
const command = (args, env) =>
  spawn(process.execPath, args, { stdio: "inherit", env });
for (const trial of list.slice(0, limit)) {
  const { name, target, cut } = trial;
  const dir = "runs/" + name + "/";
  const result = root + "/" + name + ".json";
  if (existsSync(result)) continue;
  assert(!existsSync(dir), "do not overwrite an interrupted trial");
  const stamp = { ...trial, started: Date.now() };
  const env = { ...process.env };
  env[
    {
      winner: "XR_STOP_AT",
      controller: "XR_CONTROLLER_AT",
      broker: "XR_KILL_AT",
      etcd: "XR_PAUSE_AT",
    }[target]
  ] = cut;
  let db;
  const invoke = async (...args) => {
    const [code] = await once(command(["run.mjs", ...args, name], env), "exit");
    assert.equal(code, 0);
  };
  try {
    if (target === "etcd") {
      env.XR_ETCD_PORT = "22379";
      db = await member("runs/" + suffix + "-etcd");
    }
    const proc = command(
      [
        "watch.mjs",
        name,
        ...(target === "winner" ? ["4", "chaos"] : ["2", "race"]),
      ],
      env,
    );
    const exit = once(proc, "exit");
    if (target === "etcd") {
      while (proc.exitCode === null && !existsSync(dir + "paused"))
        await delay(80);
      assert.equal(readFileSync(dir + "paused", "utf8"), cut);
      stamp.first = db.pid;
      const [, signal] = await db.stop("SIGKILL");
      db = null;
      assert.equal(signal, "SIGKILL");
      stamp.signal = signal;
      stamp.lost = Date.now();
      db = await member("runs/" + suffix + "-etcd");
      stamp.replacement = db.pid;
      stamp.returned = Date.now();
      writeFileSync(dir + "resumed", cut);
    }
    const [code] = await exit;
    assert.equal(code, 0);
    await invoke("check");
    const j = load(dir + "journal.json");
    const events = readFileSync(dir + "events.jsonl", "utf8")
      .trim()
      .split("\n")
      .map((s) => JSON.parse(s));
    const watch = readFileSync(dir + "watch.jsonl", "utf8")
      .trim()
      .split("\n")
      .map((s) => JSON.parse(s));
    assert.equal(j.state.phase, "serving");
    assert.equal(j.state.verify.conflict.status, 409);
    assert.equal(j.state.verify.retry.status, 200);
    assert.equal(j.state.exported.rows.length, 67);
    assert.equal(j.state.exported.digest, j.state.verify.retry.digest);
    if (target === "winner")
      assert(
        events.some(
          (e) =>
            e.kind === "retired" &&
            e.phase === cut &&
            e.replacement === j.state.admission,
        ),
      );
    if (target === "controller")
      assert(
        events.some(
          (e) => e.kind === "exit" && e.cut === cut && e.signal === "SIGKILL",
        ),
      );
    if (target === "broker")
      assert(
        watch[0].signal === "SIGKILL" && watch.at(-1).operation === "resume",
      );
    stamp.winner = j.state.admission;
    stamp.verified = Date.now();
    stamp.ok = true;
  } catch (e) {
    stamp.ok = false;
    stamp.failure = e.message.slice(0, 220);
  } finally {
    try {
      if (existsSync(dir + "intent.json")) {
        await invoke("close");
        stamp.counts = load(dir + "closed.json").state.counts;
        assert(Object.values(stamp.counts).every((v) => v === 0));
      }
    } catch (e) {
      stamp.ok = false;
      stamp.cleanup = e.message.slice(0, 200);
    }
    if (db) await db.stop("SIGTERM");
    stamp.finished = Date.now();
    save(result, stamp);
    console.log("TRIAL " + JSON.stringify(stamp));
  }
  if (stamp.cleanup) break;
}
