import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { ghost } from "./checks.mjs";
export function machines() {
  const ids = [process.env.PX_A, process.env.PX_B, process.env.PX_C];
  assert(
    ids.every((id) => /^[0-9a-f-]{36}$/.test(id)) && new Set(ids).size === 3,
    "Set PX_A, PX_B, PX_C to the three dedicated lab IDs",
  );
  const lab = ids.map((id) =>
    JSON.parse(
      execFileSync(
        "boxd",
        ["machine", "get", id, "--region", "fra", "--json"],
        { encoding: "utf8" },
      ),
    ),
  );
  for (const [i, m] of lab.entries()) {
    assert(
      m.id === ids[i] &&
        m.name === "xorath-px8-" + "abc"[i] &&
        m.status === "running" &&
        m.sharing === "private" &&
        m.networks === "px8private" &&
        m.delete_after,
      "Unexpected host configuration",
    );
  }
  return ids;
}
function command(id, script, timeout = "550") {
  return [
    "machine",
    "exec",
    id,
    "--region",
    "fra",
    "--timeout",
    timeout,
    "--",
    "bash",
    "-lc",
    script,
  ];
}
export async function runLive(n, dir) {
  assert([1, 8, 32, 100].includes(n));
  const ids = machines();
  const run = "judge-" + randomUUID(),
    dest = join(dir, run);
  mkdirSync(dest, { recursive: true, mode: 0o700 });
  const env = "cd lab && source ./env && cd paradox";
  const roles = ["a", "b"];
  for (const [i, id] of ids.entries()) {
    const gate =
      "cd /tmp/px && ./etcdctl endpoint health && ./etcdctl member list | grep -c started | grep -x 3";
    const vm =
      i < 2
        ? " && test -c /dev/kvm && cd /tmp/xorath && ./inner '" +
          env +
          " && test -c /dev/kvm && test -f writers.mjs && curl -fsS http://127.0.0.1:12379/health && ../vx node list |grep worker-0 |grep alive'"
        : "";
    execFileSync("boxd", command(id, gate + vm, "45"), { stdio: "pipe" });
  }
  const begin = Date.now();
  console.log("Boxd · private Frankfurt lab ·", run);
  async function launch(role, i) {
    const cmd =
      "cd /tmp/xorath && ./inner '" +
      env +
      " && node writers.mjs " +
      role +
      " " +
      run +
      " " +
      n +
      " " +
      run +
      "'";
    const child = spawn("boxd", command(ids[i], cmd), {
      stdio: ["ignore", "pipe", "inherit"],
    });
    let lines = "";
    child.stdout.on("data", (data) => {
      lines += data;
      process.stdout.write(data);
    });
    const [code] = await once(child, "close");
    assert.equal(code, 0, role + " failed");
    const events = lines
      .trim()
      .split(/\r?\n/)
      .filter((s) => s.startsWith('{"phase"'))
      .map((s) => JSON.parse(s));
    const output = execFileSync(
      "boxd",
      command(
        ids[i],
        "cd /tmp/xorath && ./inner '" +
          env +
          " && test -s " +
          run +
          "/cleanup.json && cat " +
          run +
          "/result.json'",
      ),
      { maxBuffer: 2 ** 22 },
    );
    const receipt = JSON.parse(output);
    writeFileSync(join(dest, role + ".json"), JSON.stringify(receipt) + "\n", {
      flag: "wx",
    });
    writeFileSync(join(dest, role + ".events"), JSON.stringify(events) + "\n", {
      flag: "wx",
    });
    return { receipt, events };
  }
  const results = await Promise.allSettled(roles.map(launch));
  for (const r of results) if (r.status === "rejected") throw r.reason;
  const [a, b] = results.map((r) => r.value);
  const verified = ghost(a.receipt, b.receipt, n, a.events, new Set());
  console.log(
    "Verified",
    JSON.stringify(verified),
    "wall ms",
    Date.now() - begin,
  );
  console.log("Unsigned local results", dest);
  return verified;
}

export async function liveFork(n, dir) {
  assert([2, 8].includes(n), "Use two or eight Python continuations");
  const [, id] = machines();
  const run = "py-" + randomUUID();
  const dest = join(dir, run);
  mkdirSync(dest, { recursive: true, mode: 0o700 });
  const env = "cd lab && source ./env && cd paradox/vmfork";
  const script =
    "cd /tmp/xorath && ./inner '" +
    env +
    " && node race.mjs " +
    n +
    " " +
    run +
    "'";
  const child = spawn("boxd", command(id, script), {
    stdio: ["ignore", "pipe", "inherit"],
  });
  let events = "";
  child.stdout.on("data", (buf) => {
    events += buf;
    process.stdout.write(buf);
  });
  const [code] = await once(child, "close");
  assert.equal(code, 0, "Python continuation experiment failed");
  const data = execFileSync(
    "boxd",
    command(
      id,
      "cd /tmp/xorath && ./inner '" + env + " && cat " + run + "/result.json'",
    ),
    { maxBuffer: 2 ** 22 },
  );
  const { verifyRace } = await import("./vmfork/validation.mjs");
  const record = JSON.parse(data);
  assert.equal(record.n, n);
  const result = verifyRace(record);
  writeFileSync(join(dest, "result.json"), data, { flag: "wx" });
  writeFileSync(
    join(dest, "events.jsonl"),
    events
      .split("\n")
      .filter((s) => s.startsWith('{"phase"'))
      .join("\n") + "\n",
    { flag: "wx" },
  );
  console.log("Verified Python continuation", JSON.stringify(result));
  console.log("Unsigned local results", dest);
}
