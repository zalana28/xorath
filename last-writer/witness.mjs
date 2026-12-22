import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { randomUUID, generateKeyPairSync } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { listen } from "../immortal/edge.mjs";
import { digest } from "../immortal/policy.mjs";
import { ledger, certify, payment } from "./fence.mjs";
import { verifyRace } from "./audit.mjs";
import { policies } from "./judge.mjs";

const [action, dir, arg] = process.argv.slice(2);
const region = "fra",
  a = process.env.WRITER_PRIMARY,
  b = process.env.WRITER_STANDBY;
assert(a && b && a !== b && [a, b].every((id) => /^[a-f0-9-]{36}$/.test(id)));
assert(process.env.FORKLINE_LAB === "isolated");
const read = (file) => JSON.parse(readFileSync(file));
const load = () => read(dir + "/receipt.json");
const save = (r) => {
  writeFileSync(dir + "/pending", JSON.stringify(r), {
    flush: true,
    mode: 0o600,
  });
  renameSync(dir + "/pending", dir + "/receipt.json");
};
async function box(...args) {
  const { stdout } = await promisify(execFile)(
    "boxd",
    ["machine", ...args, "--region", region],
    { maxBuffer: 4 * 1024 * 1024, timeout: 480000 },
  );
  return stdout.trim();
}
async function inspect(id, role) {
  const name = "xorath-imm-" + role;
  const x = JSON.parse(await box("get", name, "--json"));
  assert.equal(x.name, name);
  assert.equal(x.id, id);
  assert.equal(x.status, "running");
  assert.equal(x.sharing, "private");
  return x;
}
async function talk(id, op, data) {
  const raw = Buffer.from(JSON.stringify(data)).toString("base64url");
  const command =
    "cd /tmp/xorath && ./inner 'set -e;cd lab;source ./env; cd immortal; export IMMORTAL_PORT=31415 IMMORTAL_UPSTREAM=31416; node ../last-writer/host.mjs " +
    op +
    " " +
    raw +
    "'";
  const result = await promisify(execFile)(
    "boxd",
    [
      "machine",
      "exec",
      id,
      "--region",
      region,
      "--timeout",
      "420",
      "--",
      "bash",
      "-lc",
      command,
    ],
    { timeout: 450000, maxBuffer: 1024 * 1024 * 4 },
  );
  const line = result.stdout.split("\n").find((s) => s.startsWith("RECEIPT "));
  assert(line, "No guest receipt");
  return JSON.parse(line.slice(8));
}
function checkPair(r) {
  assert.equal(r.from, digest(a));
  assert.equal(r.to, digest(b));
  assert.notEqual(r.from, r.to);
}
async function prepare() {
  const race = verifyRace(read(arg));
  assert(race.winner !== null && !race.trials[race.winner].reasons.length);
  await Promise.all([inspect(a, "sun"), inspect(b, "moon")]);
  mkdirSync(dir, { mode: 0o700 });
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  writeFileSync(
    dir + "/private.pem",
    privateKey.export({ type: "pkcs8", format: "pem" }),
    { mode: 0o600, flag: "wx" },
  );
  const r = {
    run: randomUUID(),
    region,
    from: digest(a),
    to: digest(b),
    publicKey: publicKey.export({ type: "spki", format: "pem" }),
    terms: race.policy.id,
    slot: race.winner,
    seal: race.seal.plans,
    session: race.session,
  };
  save(r);
  const data = { ...r, sets: race.inference.sets };
  const results = await Promise.allSettled([
    talk(a, "prepare", { ...data, role: "primary" }),
    talk(b, "prepare", { ...data, role: "standby" }),
  ]);
  for (const [idx, k] of ["primary", "standby"].entries()) {
    if (results[idx].status === "rejected") {
      console.error(results[idx].reason.stderr?.slice(-600));
      continue;
    }
    r[k] = results[idx].value;
    console.log(k, r[k].machine, r[k].audit.mode);
    save(r);
  }
  assert(r.primary && r.standby);
  assert.equal(r.primary.audit.digest, r.standby.audit.digest);
  r.denied = await talk(b, "promote", { run: r.run });
  assert(r.denied.refused);
  const forged = certify(
    {
      v: 1,
      epoch: 2,
      run: r.run,
      from: r.from,
      to: r.to,
      primary: "absent",
      standby: "running",
      removal: "confirmed",
      digest: r.primary.audit.digest,
      limit: 41,
    },
    generateKeyPairSync("ed25519").privateKey,
  );
  r.wrongKey = await talk(b, "promote", { run: r.run, ticket: forged });
  assert(r.wrongKey.refused);
  console.log("Both premature promotions refused");
  save(r);
}
async function vanish() {
  const r = load();
  checkPair(r);
  assert.equal(arg, "--destroy=" + a);
  assert(r.primary && r.standby && r.denied?.refused && !r.timeline);
  await Promise.all([inspect(a, "sun"), inspect(b, "moon")]);
  const { run } = r,
    p = policies[r.terms - 1],
    start = performance.now();
  r.started = new Date().toISOString();
  r.timeline = [];
  const elapsed = () => Math.round(performance.now() - start);
  function mark(name) {
    const time = elapsed();
    r.timeline.push({ name, time });
    save(r);
    console.log(name, time);
  }
  const token = randomUUID();
  const open = (port = 0) => listen(dir + "/queue.sqlite", port, token);
  let edge = await open(),
    id = 170000;
  r.accepted = [];
  const add = async () => {
    const row = payment(++id);
    const res = await fetch("http://127.0.0.1:" + edge.port + "/payments", {
      method: "POST",
      headers: { authorization: "Bearer " + token },
      body: JSON.stringify(row),
    });
    assert.equal(res.status, 202);
    const ack = await res.json();
    assert.equal(ack, 1);
    r.accepted.push([id, elapsed()]);
  };
  let active = false,
    traffic;
  try {
    for (let k = 0; k < 40; k++) await add();
    r.written = await talk(a, "write", { run, rows: edge.rows() });
    mark("primary-40");
    r.mirror = await talk(b, "mirror", { run, rows: edge.rows().slice(0, 23) });
    mark("standby-23");
    assert.equal(r.mirror.after.mode, "staged");
    assert.equal(r.written.after.digest, ledger(p, edge.rows()));
    await add();
    assert.equal(id, 170041);
    mark("witness-41");
    // Prove acceptance survives journal close and reopen before the host is removed.
    await edge.close();
    edge = await open(edge.port);
    assert.equal(edge.rows().length, 41);
    r.reopened = digest(edge.rows());
    await inspect(a, "sun");
    await inspect(b, "moon");
    mark("removal-requested");
    active = true;
    traffic = (async () => {
      while (active && id < 170600) {
        await add();
        await wait(100);
      }
    })();
    const result = await box("remove", a, "--confirm");
    assert.match(result, /destroyed xorath-imm-sun/i);
    r.removal = result.match(/destroyed xorath-imm-sun/i)[0];
    mark("primary-destroyed");
    for (let i = 0; i < 20; i++) {
      const list = JSON.parse(await box("list", "--json"));
      assert(
        list.some(
          (m) => m.name === "xorath-imm-moon" && m.status === "running",
        ),
      );
      if (!list.some((m) => m.name === "xorath-imm-sun")) {
        r.absent = true;
        break;
      }
      await wait(500);
    }
    assert.equal(r.absent, true);
    await inspect(b, "moon");
    mark("absence-verified");
    const rows = edge.rows();
    r.ticket = certify(
      {
        v: 1,
        epoch: 2,
        run,
        from: r.from,
        to: r.to,
        primary: "absent",
        standby: "running",
        removal: "confirmed",
        digest: ledger(p, rows),
        limit: rows.length,
      },
      readFileSync(dir + "/private.pem"),
    );
    mark("certificate-issued");
    r.takeover = await talk(b, "promote", { run, ticket: r.ticket, rows });
    assert.equal(r.takeover.after.mode, "active");
    mark("survivor-active");
    active = false;
    await traffic;
    await add();
    r.final = await talk(b, "write", { run, rows: edge.rows() });
    assert.equal(r.final.after.digest, ledger(p, edge.rows()));
    r.count = edge.rows().length;
    r.journal = digest(edge.rows());
    r.reissue = await talk(b, "promote", { run, ticket: r.ticket, rows });
    assert(r.reissue.refused);
    assert.equal(r.reissue.before.mode, "active");
    mark("last-payment-verified");
  } finally {
    active = false;
    await traffic;
    await edge.close();
    save(r);
  }
}
if (action === "prepare") await prepare();
else if (action === "loss") await vanish();
else if (action === "clean") {
  const r = load();
  checkPair(r);
  assert(r.final && r.absent);
  r.cleaned = (await talk(b, "clean", { run: r.run })).empty;
  save(r);
  console.log("Inventory empty", r.cleaned);
} else throw Error("Use prepare, loss or clean");
