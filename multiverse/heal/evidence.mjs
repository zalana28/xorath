import { createPublicKey, verify, sign, createPrivateKey } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { digest } from "./supervisor.mjs";
const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
export const controller = () =>
  Object.fromEntries(
    [
      "virtax.mjs",
      "../live.mjs",
      "nginx-test.mjs",
      "demo.mjs",
      "watch.mjs",
      "service.test.mjs",
    ].map((file) => [file, digest(read(file))]),
  );
function validateRun(run, folder, expected) {
  const { host, trials, applied, sources } = run;
  const { machines, hooks, paused } = host;
  assert.equal(run.format, "xorath/5-service");
  assert.equal(paused.failure.ok, false);
  assert.equal(paused.failure.status, folder ? 503 : 200);
  assert.equal(host.source, machines[0].machine);
  assert.equal(host.source, applied.machine);
  assert(
    host.point && host.session && /@sha256:[a-f0-9]{64}$/.test(host.image),
  );
  const files = JSON.parse(read(folder + "bundle.json")).files;
  const local = Object.fromEntries(
    files.map((f) => [f, digest(read(folder + f))]),
  );
  for (const f of ["worker.mjs", "supervisor.mjs"]) local[f] = digest(read(f));
  assert.deepEqual(sources, local);
  assert.equal(machines.length, expected.length + 1);
  for (const field of ["machine", "network", "copy"]) {
    const ids = machines.slice(field === "copy" ? 1 : 0).map((m) => m[field]);
    assert(ids.every(Boolean) && new Set(ids).size === ids.length);
  }
  assert.deepEqual(
    hooks.map((h) => [h.machine, h.hook, h.stage]),
    [
      [host.source, "init", "boot"],
      [host.source, "before-capture", "P0"],
      ...machines
        .slice(1)
        .map((m) => [m.machine, "after-start-from-point", "P0"]),
    ],
  );
  assert.deepEqual(
    trials.map((r) => r.plan.index),
    expected,
  );
  const winner = expected.at(-1);
  for (const [i, r] of [...trials, applied].entries()) {
    const isSource = r === applied;
    assert.equal(r.machine, isSource ? host.source : machines[i + 1].machine);
    assert.equal(r.port, paused.port);
    assert.equal(r.initial, paused.initial);
    assert.equal(digest(r.nonce), paused.commitment);
    assert.equal(r.plan.apply, isSource);
    assert.equal(r.accepted, r.plan.index === winner);
    assert.equal(r.healthy.ok, r.accepted);
    assert(r.ms > 0);
    assert.equal(r.events[0].port, paused.port);
    if (r.accepted) {
      assert.equal(r.original, applied.data.original);
      assert(
        r.events.some(
          (e) => e.type === "promoted" && e.name === paused.commands[winner],
        ),
      );
    } else assert(!r.events.some((e) => e.type === "promoted"));
  }
  assert(trials.slice(-2).every((r) => r.accepted));
  assert(applied.accepted && applied.data.count === 3);
  assert.equal(applied.events.filter((e) => e.type === "promoted").length, 2);
  if (folder) assert(applied.data.rebuilt && applied.data.deduplicated);
  else assert(trials[1].events.some((e) => e.type === "rollback"));
}
export function check(p) {
  assert.equal(p.format, "xorath/service-report/1");
  assert.deepEqual(p.controller, controller());
  validateRun(p.notes, "", [0, 1, 2, 2]);
  validateRun(p.inbox, "inbox/", [0, 1, 1]);
  assert.notEqual(p.notes.host.point, p.inbox.host.point);
  assert.deepEqual(p.sqlite.data, p.notes.applied.data);
  assert(p.sqlite.monitor.requests > 0);
  assert.deepEqual(
    p.nginx.results.map((r) => [r.action, r.release]),
    [
      ["exit", "current"],
      ["bad-release", "stable"],
    ],
  );
  assert.deepEqual(
    p.nginx.events
      .filter((e) => e.type === "incident")
      .map((e) => e.result.status),
    [503, 200],
  );
  assert.deepEqual(
    p.nginx.events.filter((e) => e.type === "promoted").map((e) => e.name),
    ["current", "stable"],
  );
  return p;
}
export function seal(data, pem) {
  const key = createPrivateKey(pem);
  assert.equal(key.asymmetricKeyType, "ed25519");
  const payload = JSON.stringify(check(data));
  return JSON.stringify({
    payload,
    signature: sign(null, Buffer.from(payload), key).toString("hex"),
  });
}
export function open(raw, pem) {
  const { payload, signature } = JSON.parse(raw),
    key = createPublicKey(pem);
  assert(
    key.asymmetricKeyType === "ed25519" &&
      typeof payload === "string" &&
      typeof signature === "string" &&
      /^[a-f0-9]{128}$/.test(signature) &&
      verify(null, Buffer.from(payload), key, Buffer.from(signature, "hex")),
    "Untrusted evidence",
  );
  return check(JSON.parse(payload));
}
