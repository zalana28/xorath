import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { verify } from "node:crypto";
import assert from "node:assert/strict";
import { variants } from "./search.mjs";
import { hash, patch } from "./guard.mjs";
import { validate } from "./stage.mjs";
const read = (f) => readFileSync(f, "utf8");
const json = (f) => JSON.parse(read(f));
export const logs = (f) =>
  read("evidence/" + f + ".jsonl")
    .trim()
    .split("\n")
    .map(JSON.parse);
export function manifest() {
  const files = [
    "../heal/supervisor.mjs",
    "../heal/worker.mjs",
    "../heal/virtax.mjs",
    "../live.mjs",
  ];
  function walk(dir) {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      const rel = join(dir, item.name);
      if (item.isDirectory()) {
        if (!["node_modules", "runs", ".git"].includes(item.name)) walk(rel);
      } else if (
        !["evidence/signature.json", "evidence/issuer.pem"].includes(rel) &&
        /\.(mjs|json|jsonl|diff|log)$/.test(rel)
      )
        files.push(rel);
    }
  }
  walk(".");
  return Object.fromEntries(
    files.sort().map((f) => [f, hash(readFileSync(f))]),
  );
}
export function attest(key) {
  const doc = json("evidence/signature.json");
  assert.deepEqual(doc.files, manifest());
  assert(
    verify(
      null,
      Buffer.from(JSON.stringify(doc.files)),
      key,
      Buffer.from(doc.signature, "hex"),
    ),
    "Invalid issuer",
  );
}
export function checkVM(p, code, count) {
  const { host, trials, applied } = p;
  assert.equal(p.format, "xorath/5-service");
  assert.equal(host.paused.failure.reason, "content");
  assert.equal(host.machines.length, 4);
  assert.equal(host.source, host.machines[0].machine);
  assert.equal(applied.machine, host.source);
  assert.equal(p.sources["repair.mjs"], hash(code));
  for (const k of ["network", "machine", "copy"]) {
    const ids = host.machines.slice(k === "copy" ? 1 : 0).map((r) => r[k]);
    assert(ids.every(Boolean) && new Set(ids).size === ids.length);
  }
  assert.deepEqual(
    trials.map((r) => r.accepted),
    [false, true, true],
  );
  assert.deepEqual(
    trials.map((r) => r.machine),
    host.machines.slice(1).map((m) => m.machine),
  );
  assert.deepEqual(
    host.hooks.map((h) => [h.hook, h.machine]),
    [
      ["init", host.source],
      ["before-capture", host.source],
      ...trials.map((t) => ["after-start-from-point", t.machine]),
    ],
  );
  for (const [i, r] of [...trials, applied].entries()) {
    assert.equal(hash(r.nonce), host.paused.commitment);
    assert.equal(r.initial, host.paused.initial);
    assert.equal(r.port, host.paused.port);
    assert.deepEqual(r.plan, { index: i === 0 ? 0 : 1, apply: i === 3 });
    if (i > 0) {
      assert(r.healthy.ok && r.accepted);
      assert.equal(r.original, applied.data.original);
      assert(
        r.events.some((e) => e.name === "repair" && e.type === "promoted"),
      );
    }
  }
  assert.equal(applied.data.count, count);
  assert.equal(applied.data.original, applied.data.after);
}
export function checkTraffic(rows, source) {
  const state = [];
  for (const r of rows) {
    if (r.status === 409) {
      assert(
        state.some(
          (x) =>
            x.id === r.id &&
            (x.percent !== r.percent || x.cents !== (r.cents ?? 5)),
        ),
      );
      continue;
    }
    if (r.status === 400) {
      assert(r.cents < 0);
      continue;
    }
    if (r.status === 503) {
      assert.equal(r.servedBy, null);
      assert(r.replicas.every((h) => h.error));
      assert(!r.row);
      continue;
    }
    assert.equal(r.status, 200);
    if (r.row) {
      const row = r.row;
      assert.equal(row.id, r.id);
      assert.equal(
        row.result,
        Math.floor((row.cents * (100 - row.percent) + 50) / 100),
      );
      const found = state.find((x) => x.id === row.id);
      if (found) assert.deepEqual(row, found);
      else {
        assert.equal(row.seq, state.length + 1);
        state.push(row);
      }
    }
    assert.equal(r.count, state.length);
    const live = r.replicas.filter((h) => !h.error);
    assert.equal(live[0].host, r.servedBy);
    for (const h of live) {
      assert.equal(h.source, source);
      assert.equal(h.digest, hash(JSON.stringify(state)));
      assert.equal(h.count, state.length);
    }
  }
  assert.equal(state.length, 12);
  assert.equal(
    rows.filter(
      (r) =>
        ["outage", "down"].includes(r.phase) &&
        r.servedBy === "forkline-ai-green",
    ).length,
    8,
  );
  assert(
    rows.some(
      (r) =>
        r.phase === "reverse" &&
        r.servedBy === "forkline-ai-blue" &&
        r.replicas[1].error,
    ),
  );
  assert.equal(rows.filter((r) => r.replicas?.[0]?.replayed === 2).length, 2);
  assert.equal(
    rows.filter((r) => r.phase === "parallel" && r.status === 200).length,
    10,
  );
  assert(rows.some((r) => r.phase === "offline" && r.status === 503));
  assert.equal(rows.at(-1).phase, "resume");
  assert.equal(rows.at(-1).replicas.filter((r) => !r.error).length, 2);
}
export async function audit() {
  const points = new Set();
  for (const [project, id] of [
    ["invoice", "bill"],
    ["shipping", "ship"],
  ]) {
    const { fixed, examples, hidden } = await validate(
      project,
      "evidence/validated-" + id,
    );
    const folder = "evidence/approved-" + id + "/";
    assert.equal(read(folder + "approved.mjs"), fixed);
    const receipt = json(folder + "model/receipt.json");
    const last = receipt.attempts.at(-1);
    assert.equal(receipt.output, hash(fixed));
    assert.equal(
      receipt.source,
      hash(read(project + "/" + json(project + "/contract.json").source)),
    );
    assert(
      last.evaluated.some((r) => r.sha256 === receipt.output && r.failed === 0),
    );
    assert.equal(receipt.private, hidden.length);
    assert.equal(receipt.visible, examples.length);
    const before = read(
      project + "/" + json(project + "/contract.json").source,
    );
    assert(
      [...variants(before, patch(before, last.reply))].some(
        (v) => v.code === fixed && v.rule === last.rule,
      ),
    );
    for (const path of ["evidence/" + id + ".json", folder + "virtax.json"]) {
      const vm = json(path);
      checkVM(vm, fixed, examples.length + hidden.length);
      points.add(vm.host.point);
    }
  }
  assert.equal(points.size, 4);
  checkTraffic(
    [...logs("drill"), ...logs("extra"), ...logs("resilience")],
    hash(read("evidence/validated-bill/repair.mjs")),
  );
}
