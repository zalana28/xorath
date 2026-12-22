import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { verify } from "node:crypto";
import { digest, checkPart } from "./policy.mjs";
import { plans, explain } from "./plans.mjs";
import { input, BASE, MORE, fingerprint, oracle } from "./data.mjs";
const read = (f) => readFileSync(f, "utf8");
export const json = (f) => JSON.parse(read(f));
const F = BASE + MORE;
export function catalog() {
  const files = {};
  function scan(dir) {
    for (const e of readdirSync(dir || ".", { withFileTypes: true }).sort(
      (a, b) => (a.name < b.name ? -1 : 1),
    )) {
      const file = dir ? dir + "/" + e.name : e.name;
      if (
        [
          "runs",
          ".git",
          "node_modules",
          "evidence/issuer.pem",
          "evidence/signature.json",
        ].includes(file)
      )
        continue;
      if (e.name === "node_modules" && e.isDirectory()) continue;
      if (e.isDirectory()) scan(file);
      else if (
        /(\.cjs|\.css|\.html|\.mjs|\.json|\.log|Dockerfile|\.dockerignore)$/.test(
          file,
        )
      ) {
        assert(e.isFile());
        files[file] = digest(read(file));
      }
    }
  }
  scan("");
  return files;
}
export function signature(
  key = read("evidence/issuer.pem"),
  signed = json("evidence/signature.json"),
) {
  assert.equal(
    digest(key),
    "8e3daad91623deee0fd3ab738cc21c812d88f16150df00348449584e3e93adf0",
    "Unexpected issuer",
  );
  assert(
    verify(
      null,
      Buffer.from(JSON.stringify(signed.files)),
      key,
      Buffer.from(signed.signature, "base64"),
    ),
    "Bad signature",
  );
  assert.deepEqual(catalog(), signed.files, "Signed files changed");
}
export async function checkModel(dir) {
  const p = json(dir + "/patch.json");
  const attempts = json(dir + "/attempts.json");
  assert.deepEqual(p.spec, json("model.json"));
  const accepted = attempts.filter((a) => !a.rejected);
  assert.deepEqual(
    accepted.map((a) => a.i),
    [0, 1, 2, 3],
  );
  assert.deepEqual(
    accepted.map((a) => a.expr),
    p.expressions,
  );
  for (const a of attempts) {
    if (a.rejected) await assert.rejects(checkPart(a.i, a.expr));
    else assert(a.reply.includes(a.expr));
  }
  return plans(dir);
}
export function* incidentRows(seed) {
  for (let i = 1; i <= BASE; i++) {
    const [id, a, r] = input(i, seed);
    const damaged = id > BASE - 1000;
    const f = damaged ? Math.floor(a / 100) : Math.ceil(a / 100);
    yield [id, a, r, f, damaged ? a - f - r : a + f - r];
  }
}
function metric(m) {
  for (const n of [m.pid, m.fd, m.rss])
    assert(Number.isSafeInteger(n) && n > 0);
  for (const n of [m.cpu.system, m.cpu.user])
    assert(Number.isFinite(n) && n >= 0);
  assert.match(m.io, /read_bytes: \d+\nwrite_bytes: \d+/);
}
const validMs = (n) => assert(Number.isFinite(n) && n >= 0);
export function checkIncident(r, strategies, seen = new Set()) {
  const seed = r.seed;
  assert(Number.isSafeInteger(seed) && seed >= 1 && seed <= 20);
  assert.equal(r.proposal, digest(strategies));
  assert.match(r.image, /@sha256:[a-f0-9]{64}$/);
  function unique(id, prefix) {
    assert(
      id.startsWith(prefix) && id.length > 12 && !seen.has(id),
      "Duplicate or invalid ID " + id,
    );
    seen.add(id);
  }
  unique(r.session, "ph-");
  unique(r.source.machine, "mch_");
  unique(r.point, "pnt_");
  unique(r.route.id, "prt_");
  assert.equal(r.route.machine, r.source.machine);
  assert.equal(r.incident.machine, r.source.machine);
  assert.equal(r.incident.status, 200);
  assert.equal(r.incident.mode, "incident");
  const bad = fingerprint(incidentRows(seed));
  const good = oracle(seed, BASE);
  const full = [0, 1, 2].map((i) => oracle(seed, F + i));
  function audit(a, count, hash, wrong = 0) {
    assert.equal(a.digest, hash, "Row digest mismatch");
    assert.equal(a.count, count);
    assert.equal(a.wrong, wrong);
    assert.equal(a.integrity, "ok");
    const [id, amount, rebate] = input(99001, seed);
    const fee = wrong ? Math.floor(amount / 100) : Math.ceil(amount / 100);
    assert.deepEqual(a.sample, {
      id,
      amount,
      rebate,
      fee,
      total: amount + (wrong ? -fee : fee) - rebate,
    });
  }
  audit(r.incident, BASE, bad, 1000);
  assert.equal(r.journal.accepted, MORE);
  assert.equal(r.journal.status, 202);
  assert.equal(r.journal.timings.length, MORE / 100);
  r.journal.timings.forEach(validMs);
  assert(r.journal.ms >= Math.max(...r.journal.timings));
  assert.equal(r.trials.length, 6);
  for (const [i, t] of r.trials.entries()) {
    const s = strategies[i];
    assert.equal(t.name, s.name);
    unique(t.machine, "mch_");
    unique(t.network, "net_");
    unique(t.disk, "dsk_");
    assert.equal(digest(t.memory), r.source.commitment);
    assert.deepEqual(
      t.events.map((e) => e.moment),
      ["before-capture", "after-start-from-point"],
    );
    assert.equal(t.events[0].wal.busy, 0);
    assert.equal(t.events[0].mode, "fenced");
    assert.equal(t.events[1].mode, "branch");
    for (const m of [t.prior, t.metrics, ...t.events.map((e) => e.metrics)])
      metric(m);
    assert.equal(t.prior.pid !== t.metrics.pid, Boolean(s.restart));
    assert.deepEqual(
      t.modules,
      ["fee", "total"].map((f) =>
        digest(s.code ? s.code[f] : read("broken/" + f + ".mjs")),
      ),
    );
    assert.deepEqual(t.changes, s.sql ? [BASE, BASE] : []);
    audit(t.before, BASE, bad, 1000);
    audit(t.after, BASE, s.sql ? good : bad, s.sql ? 0 : 1000);
    const rebates = Array.from(
      { length: 50 },
      (_, k) => input(200001 + k, seed)[2],
    ).filter(Boolean).length;
    assert.equal(t.failed, [50, rebates, 0, 50, 0, 0][i]);
    assert.deepEqual(t.reasons, explain(t, good));
    assert.equal(t.reasons.length === 0, i >= 4);
    assert(
      t.startMs >= 0 && t.startMs <= t.runningMs && t.runningMs <= t.finishedMs,
    );
  }
  const race = r.trials.slice(0, 5);
  assert(
    Math.max(...race.map((t) => t.startMs)) <
      Math.min(...race.map((t) => t.finishedMs)),
  );
  assert(r.trials[5].startMs >= Math.max(...race.map((t) => t.finishedMs)));
  const [win, reserve] = r.trials.slice(4).map((t) => t.machine);
  assert.equal(r.staged.length, 2);
  for (const [i, step] of [...r.staged, r.catchup, r.restored].entries()) {
    assert.equal(step.machine, [win, reserve, reserve, win][i]);
    assert.equal(step.inserted, i < 2 ? MORE : 1);
    const offset = Math.max(0, i - 1);
    audit(step.audit, F + offset, full[offset]);
  }
  assert.equal(r.routes.length, 3);
  for (const [i, step] of r.routes.entries()) {
    const machine = [win, reserve, win][i];
    assert.equal(step.id, r.route.id);
    assert.equal(step.port, r.route.port);
    assert.equal(step.machine, machine);
    assert.deepEqual(step.health, { machine, mode: "staged", status: 200 });
    assert.equal(step.blocked, 409);
    assert.deepEqual(step.confirm, { machine, mode: "active", status: 200 });
    assert.equal(step.digest, full[i]);
    validMs(step.ms);
  }
  for (const [i, event] of [r.first, r.second].entries()) {
    const machine = [win, reserve][i];
    assert.equal(event.id, F + i + 1);
    assert.deepEqual(event.first, { status: 200, machine, inserted: 1 });
    assert.deepEqual(event.duplicate, { status: 200, machine, inserted: 0 });
    assert.equal(event.conflict, 409);
  }
  assert.equal(r.fence, 409);
  assert.equal(r.rollbackFence, 409);
  assert.equal(r.final.machine, win);
  assert.equal(r.final.status, 200);
  assert.equal(r.final.mode, "active");
  audit(r.final, F + 2, full[2]);
  const { reply, events, hibernated } = r.forensics;
  assert.equal(hibernated, true);
  assert.deepEqual(
    events.map((e) => e.moment),
    ["before-capture", "after-wake"],
  );
  assert.equal(events[1].mode, "forensic");
  assert.equal(reply.mode, "forensic");
  assert.equal(reply.blocked, true);
  assert.equal(digest(reply.memory), r.source.commitment);
  audit(reply.original, BASE, bad, 1000);
  assert(
    r.totalMs >= r.elapsedMs &&
      r.elapsedMs >= r.recoveryMs &&
      r.recoveryMs >= r.captureMs &&
      r.captureMs > 0,
  );
  assert.equal(r.cleaned, true);
  return r;
}
export function checkRollback(r) {
  assert.equal(r.seed, 21);
  assert.equal(new Set([r.source, r.current, r.stale]).size, 3);
  assert.equal(r.original, oracle(r.seed, BASE));
  assert.equal(r.next, oracle(r.seed, BASE + 1));
  const ev = r.handoff.events;
  assert.equal(r.handoff.rolledBack, true);
  assert.deepEqual(
    ev.map((e) => e.name),
    ["fenced", "routed", "audited", "rejected", "routed", "audited", "active"],
  );
  assert.deepEqual(
    ev.map((e) => e.machine),
    [r.current, r.stale, r.stale, r.stale, r.current, r.current, r.current],
  );
  ev.forEach((e, i) => {
    validMs(e.atMs);
    if (i) assert(e.atMs >= ev[i - 1].atMs);
  });
  assert.equal(ev[1].port, ev[4].port);
  assert.equal(ev[2].digest, r.original);
  assert.equal(ev[2].count, BASE);
  assert.equal(ev[3].reason, "Stale ledger");
  assert.equal(ev[5].digest, r.next);
  assert.equal(ev[5].count, BASE + 1);
  assert.deepEqual(r.write, { machine: r.current, status: 200, inserted: 1 });
  assert.deepEqual(r.retry, { machine: r.current, status: 200, inserted: 0 });
  assert.equal(r.final.machine, r.current);
  assert.equal(r.final.count, BASE + 1);
  assert.equal(r.final.status, 200);
  assert.equal(r.final.integrity, "ok");
  assert.equal(r.final.wrong, 0);
  assert.equal(r.final.digest, r.next);
  assert.equal(r.cleaned, true);
}
