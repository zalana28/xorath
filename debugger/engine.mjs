import assert from "node:assert/strict";
import { isDeepStrictEqual as same } from "node:util";
import {
  createHash,
  sign,
  verify,
  createPublicKey,
  createPrivateKey,
} from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const hash = (s) => createHash("sha256").update(s).digest("hex");
export const read = (p) => fs.readFileSync(p, "utf8");
export const write = (p, v) =>
  fs.writeFileSync(p, v, { flag: "wx", mode: 0o600 });
function local({ input, base, branches, worker }) {
  const runs = branches.map((code) => {
    const cwd = fs.mkdtempSync(join(tmpdir(), "xorath-"));
    try {
      for (const [file, value] of Object.entries({
        "input.json": input,
        "worker.mjs": worker,
        "base.mjs": base,
        "branch.mjs": code,
        local: "",
      }))
        write(join(cwd, file), value);
      const r = spawnSync(process.execPath, ["worker.mjs"], {
        cwd,
        env: {},
        timeout: 15000,
        killSignal: "SIGKILL",
      });
      if (r.error) throw r.error;
      if (fs.existsSync(join(cwd, "failure")))
        throw Error(JSON.parse(read(join(cwd, "failure"))));
      assert.equal(r.status, 0, "Worker failed");
      return JSON.parse(read(join(cwd, "result")));
    } finally {
      fs.rmSync(cwd, { force: true, recursive: true });
    }
  });
  return { host: { backend: "local" }, runs };
}
function changes(a, b, path = "", out = []) {
  if (same(a, b)) return out;
  if (
    a &&
    b &&
    typeof a === "object" &&
    typeof b === "object" &&
    Array.isArray(a) === Array.isArray(b)
  ) {
    for (const k of [
      ...new Set([...Object.keys(a), ...Object.keys(b)]),
    ].sort()) {
      changes(
        Object.hasOwn(a, k) ? a[k] : undefined,
        Object.hasOwn(b, k) ? b[k] : undefined,
        path + "/" + k.replaceAll("~", "~0").replaceAll("/", "~1"),
        out,
      );
    }
  } else out.push({ path, before: a, after: b });
  return out;
}
export function analyze({ host, runs, checkpoint, count, format }) {
  assert.equal(format, "xorath/4");
  assert(["local", "virtax"].includes(host.backend));
  assert(
    Number.isSafeInteger(checkpoint) && checkpoint >= 0 && checkpoint < count,
  );
  assert.equal(runs.length, 3);
  const [a, b, control] = runs;
  for (const r of runs) {
    assert.equal(r.trace.length, count);
    assert.equal(r.prefix, hash(JSON.stringify(r.trace.slice(0, checkpoint))));
    assert.equal(r.prefix, a.prefix, "Prefix mismatch");
    r.trace.forEach((e, i) => assert.equal(e.record, i + 1));
    if (host.backend === "virtax") {
      assert.equal(host.paused.commitment, hash(r.nonce), "Memory mismatch");
      assert.equal(host.paused.prefix, r.prefix);
    }
  }
  if (host.backend === "virtax") {
    assert(host.point && host.session && host.machines.length === 4);
    for (const field of ["machine", "network"]) {
      const ids = host.machines.map((m) => m[field]);
      assert(
        ids.every(Boolean) && new Set(ids).size === 4,
        "Duplicated or missing resource",
      );
    }
    const [source, ...restores] = host.machines;
    const events = [
      [source, "init", "boot"],
      [source, "before-capture", "P0"],
      ...restores.map((m) => [m, "after-start-from-point", "P0"]),
    ];
    assert.deepEqual(
      host.hooks.map((h) => [h.machine, h.hook, h.stage]),
      events.map(([m, h, s]) => [m.machine, h, s]),
    );
  }
  assert(same(a.trace, control.trace), "Unstable baseline replay");
  const diff = [];
  for (let i = checkpoint; i < count; i++) {
    const delta = changes(a.trace[i], b.trace[i]);
    if (delta.length) diff.push({ record: i + 1, changes: delta });
  }
  return {
    backend: host.backend,
    checkpoint,
    count,
    changed: diff.length,
    first: diff[0] ?? null,
    diff,
  };
}
export async function run({ backend, rows, base, candidate, checkpoint }) {
  assert(["local", "virtax"].includes(backend), "Unknown backend");
  assert(
    Number.isSafeInteger(checkpoint) &&
      checkpoint >= 0 &&
      checkpoint < rows.length,
    "Invalid checkpoint",
  );
  const worker = read(new URL("./worker.mjs", import.meta.url));
  const input = JSON.stringify({
    rows,
    checkpoint,
    local: backend === "local",
  });
  assert(
    [input, base, candidate].every((s) => Buffer.byteLength(s) <= 750000),
    "Input too large",
  );
  const execute =
    backend === "local" ? local : (await import("./live.mjs")).live;
  const result = await execute({
    input,
    base,
    worker,
    branches: [base, candidate, base],
  });
  const proof = {
    format: "xorath/4",
    created: new Date().toISOString(),
    checkpoint,
    count: rows.length,
    sha256: {
      rows: hash(JSON.stringify(rows)),
      base: hash(base),
      candidate: hash(candidate),
      worker: hash(worker),
    },
    ...result,
  };
  analyze(proof);
  return proof;
}
export function fingerprint(key) {
  return hash(key.export({ type: "spki", format: "der" }));
}
export function seal(proof, pem) {
  const key = createPrivateKey(pem);
  assert.equal(key.asymmetricKeyType, "ed25519");
  const payload = JSON.stringify(proof);
  return JSON.stringify({
    payload,
    signature: sign(null, Buffer.from(payload), key).toString("hex"),
  });
}
export function open(text, pem) {
  const { payload, signature } = JSON.parse(text),
    key = createPublicKey(pem);
  assert(
    key.asymmetricKeyType === "ed25519" &&
      typeof payload === "string" &&
      typeof signature === "string" &&
      /^[a-f0-9]{128}$/.test(signature) &&
      verify(null, Buffer.from(payload), key, Buffer.from(signature, "hex")),
    "Untrusted signature",
  );
  return { issuer: fingerprint(key), ...analyze(JSON.parse(payload)) };
}
