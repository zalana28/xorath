import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { analyze, open, run, seal, read } from "./engine.mjs";
const opts = {
  backend: "local",
  rows: read("example/orders.jsonl").trim().split("\n").map(JSON.parse),
  base: read("example/baseline.mjs"),
  candidate: read("example/candidate.mjs"),
  checkpoint: 2,
};
const proof = await run(opts);
test("finds rounding error in all four channels", () => {
  const { first, changed } = analyze(proof);
  assert.equal(changed, 2);
  assert.equal(first.record, 4);
  assert.deepEqual(
    first.changes.map((c) => c.path),
    ["/files/ledger.json", "/logs/0/tax", "/output/total", "/state/tax"],
  );
  assert.equal(first.changes[2].before, 2139);
  assert.equal(first.changes[2].after, 2138);
});
test("no false positive on identical code", async () =>
  assert.equal(
    analyze(await run({ ...opts, candidate: opts.base })).first,
    null,
  ));
test("transient divergence, escaped JSON pointer, last row convergence", async () => {
  const base = "export const step=()=>({})";
  const candidate = 'export const step=(r,s,c)=>c.record===3?{"a/b~":null}:{}';
  const { first, changed } = analyze(await run({ ...opts, base, candidate }));
  assert.equal(changed, 1);
  assert.equal(first.record, 3);
  assert.equal(first.changes[0].path, "/output/a~1b~0");
});
test("rejects unstable controls", () => {
  const bad = structuredClone(proof);
  bad.runs[2].trace[4].output.total++;
  assert.throws(() => analyze(bad), /Unstable/);
});
test("rejects mismatched memory commitment", () => {
  const bad = structuredClone(proof);
  bad.host = { backend: "virtax", paused: { commitment: "wrong" } };
  assert.throws(() => analyze(bad), /Memory mismatch/);
});
test("rejects invalid boundaries and backend", async () => {
  for (const checkpoint of [-1, 1.1, 5])
    await assert.rejects(run({ ...opts, checkpoint }), /checkpoint/);
  await assert.rejects(run({ ...opts, backend: "typo" }), /backend/);
});
test("guest exception aborts experiment", async () =>
  await assert.rejects(
    run({ ...opts, candidate: 'throw Error("broken")' }),
    /broken/,
  ));
test("no symlinks in artifacts", async () =>
  await assert.rejects(
    run({
      ...opts,
      candidate:
        'import fs from "node:fs";export function step(){fs.symlinkSync("../input.json","link");return 0}',
    }),
    /Unsupported/,
  ));
test("signature, payload, key substitution and trailing junk", () => {
  const keys = () =>
    generateKeyPairSync("ed25519", {
      privateKeyEncoding: { format: "pem", type: "pkcs8" },
      publicKeyEncoding: { format: "pem", type: "spki" },
    });
  const { privateKey, publicKey } = keys(),
    text = seal(proof, privateKey);
  assert.equal(open(text, publicKey).first.record, 4);
  assert.throws(() => open(text, keys().publicKey), /signature/);
  assert.throws(
    () => open(text.replace("2139", "9999"), publicKey),
    /signature/,
  );
  const bad = JSON.parse(text);
  bad.signature += "00";
  assert.throws(() => open(JSON.stringify(bad), publicKey), /signature/);
});

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("reproduce all three signed Boxd traces locally from published inputs", async () => {
  const dir = mkdtempSync(join(tmpdir(), "xorath-stock-"));
  try {
    execFileSync(process.execPath, ["example/stock.mjs", dir]);
    const stock = {
      backend: "local",
      rows: read(join(dir, "stock.jsonl")).split("\n").map(JSON.parse),
      base: read(join(dir, "current.mjs")),
      candidate: read(join(dir, "proposed.mjs")),
      checkpoint: 500,
    };
    for (const [name, config, first] of [
      ["demo", opts, 4],
      ["equal", { ...opts, checkpoint: 0, candidate: opts.base }, null],
      ["stock/stock", stock, 777],
    ]) {
      const text = read("evidence/" + name + ".json");
      const report = open(
        text,
        read(
          name.includes("/")
            ? "evidence/stock/issuer.pem"
            : "evidence/issuer.pem",
        ),
      );
      assert.equal(report.first?.record ?? null, first);
      const remote = JSON.parse(JSON.parse(text).payload);
      const replay = await run(config);
      assert.deepEqual(replay.sha256, remote.sha256);
      assert.deepEqual(
        replay.runs.map((x) => x.trace),
        remote.runs.map((x) => x.trace),
      );
    }
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});
test("reject duplicated networks and missing lifecycle events", () => {
  const remote = JSON.parse(JSON.parse(read("evidence/demo.json")).payload);
  remote.host.hooks.pop();
  assert.throws(() => analyze(remote));
  remote.host.machines[1].network = remote.host.machines[0].network;
  assert.throws(() => analyze(remote), /Duplicated/);
});
