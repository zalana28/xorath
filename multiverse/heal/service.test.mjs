import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, copyFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { supervise, validate, probe } from "./supervisor.mjs";
import { incident, api, automatic, durability } from "./incident.mjs";
function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), "heal-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const command = (name, mode) => ({
  name,
  argv: [
    "{node}",
    "-e",
    `
let requests=0
const mode=${JSON.stringify(mode)}
require('http').createServer((req,res)=>{
 if(req.url==='/slow')return setTimeout(()=>res.end('drained'),950)
 if(req.url==='/stall')return
 if(req.url==='/huge')return res.end('x'.repeat(65537))
 if(req.url==='/read')requests++
 res.end(mode==='bad'||(mode==='late'&&requests>4)?'wrong':'ok')
}).listen(+process.env.PORT,'127.0.0.1')
`,
  ],
});
const good = command("old", "ok"),
  bad = command("broken", "bad");
const manifest = {
  commands: [good],
  checks: [{ path: "/read", status: 200, text: "ok" }],
  interval: 100,
};
async function withService(m, fn) {
  const s = await supervise(m, process.cwd());
  const ctrl = new AbortController();
  try {
    await fn(s, ctrl);
  } finally {
    ctrl.abort();
    await s.close();
  }
}
test("SQLite content incident, failed canary, promotion and persistent writes", async (t) => {
  const dir = temp(t);
  copyFileSync(new URL("notes.mjs", import.meta.url), join(dir, "notes.mjs"));
  const { svc, failure } = await incident(dir);
  try {
    assert.equal(failure.status, 200);
    const run = await automatic(svc);
    assert(run.requests > 1);
    assert(
      svc.events.some((e) => e.type === "rollback" && e.name === "partial"),
    );
    assert.equal((await durability(svc)).count, 3);
    assert.deepEqual(await api(svc, "/notes/3"), { text: "after recovery ✓" });
  } finally {
    await svc.close();
  }
});
test("rollback after the new process starts serving ordinary requests", async () => {
  await withService(
    { ...manifest, commands: [good, command("late", "late")] },
    async (s) => {
      assert.equal(await s.repair([1]), false);
      assert.equal(s.name, "old");
      assert(
        s.events.some((e) => e.stage === "probation" && e.type === "rollback"),
      );
      assert((await s.health()).ok);
    },
  );
});
test("no candidate passes, no switch and no parallel repair", async () => {
  await withService(
    {
      ...manifest,
      commands: [
        good,
        bad,
        { name: "missing", argv: ["/nonexistent-xorath-bin"] },
      ],
    },
    async (s) => {
      const job = s.repair([1, 2]);
      assert.equal(await s.repair([1]), false);
      assert.equal(await job, false);
      assert((await s.health()).ok);
      assert.equal(s.events.at(-1).type, "exhausted");
    },
  );
});
test("in-flight requests drain on promotion", async () => {
  await withService(
    { ...manifest, commands: [good, command("new", "ok")] },
    async (s) => {
      const slow = fetch("http://127.0.0.1:" + s.port + "/slow").then((r) =>
        r.text(),
      );
      await wait(80);
      assert(await s.repair([1]));
      assert.equal(await slow, "drained");
    },
  );
});
test("timeout and oversized response fail closed", async () => {
  await withService(manifest, async (s) => {
    for (const path of ["/stall", "/huge"]) {
      const result = await probe(
        s.port,
        [{ path, status: 200, text: "ok" }],
        150,
      );
      assert(!result.ok);
    }
  });
});
test("circuit opens after persistent faults", async () => {
  await withService(
    { ...manifest, commands: [bad], attempts: 1 },
    async (s, ctrl) => {
      const loop = s.watch(ctrl.signal);
      try {
        for (
          let i = 0;
          i < 50 && !s.events.some((e) => e.type === "circuit-open");
          i++
        )
          await wait(80);
        assert(s.events.some((e) => e.type === "circuit-open"));
        assert.equal(s.events.filter((e) => e.type === "testing").length, 1);
      } finally {
        ctrl.abort();
        await loop;
      }
    },
  );
});
test("reject incomplete or malformed service contracts", () => {
  for (const patch of [
    { commands: [] },
    { commands: [good, good] },
    { checks: [] },
    { port: -1 },
    { attempts: 0 },
    { checks: [{ path: "//external", status: 200, text: "ok" }] },
  ])
    assert.throws(() => validate({ ...manifest, ...patch }));
});
test("watch entry point starts on loopback and releases service on SIGTERM", async (t) => {
  const file = join(temp(t), "service.json");
  writeFileSync(file, JSON.stringify(manifest));
  const cli = spawn(
    process.execPath,
    [fileURLToPath(new URL("watch.mjs", import.meta.url)), file],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  const exit = once(cli, "exit");
  let port;
  try {
    const [line] = await once(cli.stdout, "data", {
      signal: AbortSignal.timeout(8000),
    });
    port = JSON.parse(String(line).split("\n")[0]).port;
    assert((await probe(port, manifest.checks)).ok);
  } finally {
    cli.kill("SIGTERM");
    await exit;
  }
  assert(!(await probe(port, manifest.checks)).ok);
});

test("manifest-only recovery of Python HTTP server via watch CLI", async () => {
  const cli = spawn(process.execPath, ["watch.mjs", "examples/web.json"], {
    cwd: new URL(".", import.meta.url),
    stdio: ["ignore", "pipe", "inherit"],
  });
  const exit = once(cli, "exit");
  const lines = [];
  try {
    let output = "";
    cli.stdout.on("data", (buf) => {
      output += buf;
    });
    for (let i = 0; i < 120 && !output.includes('"promoted"'); i++)
      await wait(100);
    for (const line of output.trim().split("\n")) lines.push(JSON.parse(line));
    assert.equal(lines.at(-1).type, "promoted");
    assert.equal(lines.at(-1).name, "stable");
    assert(
      (
        await probe(lines[0].port, [
          { path: "/", status: 200, text: "ready\n" },
        ])
      ).ok,
    );
  } finally {
    cli.kill("SIGTERM");
    await exit;
  }
});
