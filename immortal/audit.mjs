import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { verify, createHash } from "node:crypto";
import { digest, compile } from "./policy.mjs";
import {
  strategies,
  profiles,
  fixture,
  probes,
  diagnose,
  failures,
  assess,
  elect,
  price,
  input,
  BASE,
  state,
} from "./contract.mjs";
const read = (f) => readFileSync(f, "utf8");
export const json = (f) => JSON.parse(read(f));

export function catalog() {
  const files = {};
  function scan(dir) {
    for (const e of readdirSync(dir || ".", { withFileTypes: true }).sort(
      (a, b) => (a.name < b.name ? -1 : 1),
    )) {
      const file = dir ? dir + "/" + e.name : e.name;
      if (
        ["runs", ".git", "node_modules", "evidence/signature.json"].includes(
          file,
        )
      )
        continue;
      if (e.name === "node_modules" && e.isDirectory()) continue;
      if (e.isDirectory()) scan(file);
      else if (e.name !== ".DS_Store") {
        assert(e.isFile());
        files[file] = createHash("sha256")
          .update(readFileSync(file))
          .digest("hex");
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
export function model(dir) {
  const p = json(dir + "/patch.json"),
    attempts = json(dir + "/attempts.json");
  assert.deepEqual(p.spec, json("model.json"));
  assert.equal(p.proposals.length, 4);
  for (const [i, v] of p.proposals.entries()) {
    const ok = attempts.filter((a) => a.variant === i && !a.rejected);
    assert.deepEqual(
      ok.map((a) => a.i),
      [0, 1, 2, 3],
    );
    assert.deepEqual(
      ok.map((a) => a.expr),
      v.expressions,
    );
    assert.deepEqual(
      { expressions: v.expressions, ...compile(v.expressions) },
      v,
    );
  }
  return strategies(p.proposals);
}
function distinct(values) {
  assert(values.every(Boolean));
  assert.equal(values.length, new Set(values).size);
}
function routed(x, vm, id, expected, outcome) {
  assert.equal(x.outcome, outcome);
  assert.equal(x.digest, expected);
  assert.equal(x.route.machine, vm);
  assert.equal(x.route.id, id);
  assert.equal(x.route.blocked, 409);
  assert.deepEqual(x.route.confirmed, {
    status: 200,
    machine: vm,
    mode: "active",
  });
  const seq = x.events.map((e) => e.name);
  assert.equal(seq[0], "preflight");
  assert.equal(seq.at(-1), "active");
  assert(
    seq.indexOf("sealed") > 0 && seq.indexOf("route") > seq.indexOf("sealed"),
  );
  assert.equal(seq.at(-2), "network-audit");
  if (x.from) assert(["fence", "resume-fenced"].includes(seq[1]));
  if (outcome === "rolled-back")
    assert(seq.indexOf("rollback-route") > seq.indexOf("route"));
  assert(x.elapsedMs >= x.route.activationMs && x.route.activationMs > 0);
}
export function check(r, plans) {
  const {
    seed,
    trials,
    replica,
    controller,
    gateway: g,
    diagnosis: d,
    forensics: a,
  } = r;
  const f = fixture(seed),
    desired = state(f.released),
    original = state(f.stored);
  assert.equal(r.profile, profiles[f.kind]);
  assert.equal(r.proposal, digest(plans));
  assert.equal(r.incident.digest, original);
  assert.equal(r.incident.machine, r.source.machine);
  assert.equal(r.incident.count, BASE);
  assert.equal(r.port.machine, r.source.machine);
  assert.equal(r.incident.status, 200);
  assert.equal(r.incident.integrity, "ok");
  const restart = trials[0];
  assert.deepEqual(
    d,
    diagnose(
      f.stored,
      f.released,
      restart.observed,
      seed,
      restart.modules,
      d.logs,
    ),
  );
  assert.deepEqual(d.logs[1].samples, restart.observed.slice(0, 3));
  const all = [...trials, replica];
  assert.equal(trials.length, 7);
  distinct([r.source.machine, ...all.map((t) => t.machine)]);
  for (const key of ["network", "disk"]) distinct(all.map((t) => t[key]));
  assert(
    Math.max(...trials.map((t) => t.startMs)) <
      Math.min(...trials.map((t) => t.finishedMs)),
  );
  assert.deepEqual(
    trials.map((t) => t.name),
    plans.map((t) => t.name),
  );
  for (const t of all) {
    const plan = plans.find((p) => p.name === t.name);
    assert(t.startMs <= t.runningMs && t.runningMs < t.finishedMs);
    assert.deepEqual(
      t.modules,
      ["fee", "total"].map((k) => digest((plan.code || f.code)[k])),
    );
    assert.equal(t.edits, (plan.code ? 2 : 0) + (plan.sql?.length || 0));
    assert.equal(t.before.digest, original);
    assert.equal(t.before.integrity, "ok");
    assert.equal(t.before.count, BASE);
    assert.equal(t.after.count, BASE);
    assert.equal(t.after.integrity, "ok");
    assert.equal(digest(t.memory), r.source.commitment);
    assert.deepEqual(
      t.events.map((e) => e.moment),
      ["before-capture", "after-start-from-point"],
    );
    assert.deepEqual(t.events[0].wal, { busy: 0, log: 0, checkpointed: 0 });
    assert.equal(t.failed, failures(t.observed, seed));
    assert.equal(t.changes.length, plan.sql?.length || 0);
    assert(
      t.changes.every(
        (n) => Number.isInteger(n) && n >= 0 && n <= d.ids.length,
      ),
    );
    assert.deepEqual(t.reasons, assess(t, original, desired, d, seed));
    assert(
      t.metrics.fd > 0 &&
        t.metrics.rss > 0 &&
        t.metrics.cpu.user > 0 &&
        t.metrics.io.includes("read_bytes"),
    );
  }
  const winner = elect(trials);
  assert.equal(winner.name, r.winner);
  assert.equal(replica.name, winner.name);
  assert.equal(replica.reasons.length, 0);
  assert(r.rejectAll && trials.some((t) => t.reasons.length));
  assert.match(g.endpoint, /^http:\/\/127\.0\.0\.1:\d+\/payments$/);
  assert.equal(g.samples.length, g.accepted);
  assert.deepEqual(g.duplicate, [202, 0]);
  assert.equal(g.conflict[0], 409);
  for (const label of [
    "before",
    "diagnose",
    "trials",
    "active",
    "rollback",
    "controller",
    "after",
  ])
    assert(
      g.samples.some((s) => s[0] === label),
      label,
    );
  for (const [i, s] of g.samples.entries()) {
    assert(s[1] > (g.samples[i - 1]?.[1] ?? -1) && s[2] >= 0);
    assert.deepEqual(s.slice(3), [202, 1]);
  }
  const rows = Array.from({ length: g.accepted }, (_, i) =>
    price(input(BASE + i + 1, seed)),
  );
  const h = (n) => state([...f.released, ...rows.slice(0, n)]);
  assert(r.watermark > 0 && r.watermark < r.sealed && r.sealed < rows.length);
  const sealed = h(r.sealed);
  routed(r.promotion, winner.machine, r.port.id, h(r.watermark), "promoted");
  assert.equal(r.stale.digest, sealed);
  assert.equal(r.stale.outcome, "rejected");
  assert.deepEqual(
    r.stale.events.map((e) => e.name),
    ["reject-stale"],
  );
  assert.equal(r.stale.route, undefined);
  routed(r.rollback, winner.machine, r.port.id, sealed, "rolled-back");
  assert.equal(r.rollback.reason, "Injected post-route failure");
  for (const v of [r.stale, r.rollback, controller.decision]) {
    assert.equal(v.from, winner.machine);
    assert.equal(v.to, replica.machine);
  }
  assert(controller.secondWriterBlocked);
  assert.deepEqual(
    controller.exits,
    controller.resume
      ? [
          [null, "SIGKILL"],
          [0, null],
        ]
      : [[0, null]],
  );
  if (controller.resume) {
    assert.equal(controller.interrupted.route.machine, replica.machine);
    assert.equal(controller.interrupted.events.at(-1).name, "network-audit");
    assert.equal(controller.decision.events[1].name, "resume-fenced");
    assert(g.samples.some((s) => s[0] === "resume"));
  }
  routed(controller.decision, replica.machine, r.port.id, sealed, "promoted");
  assert.equal(r.final.digest, h(g.accepted));
  assert.equal(r.final.machine, replica.machine);
  assert.equal(r.final.count, BASE + rows.length);
  assert.equal(r.final.mode, "active");
  assert.equal(r.final.integrity, "ok");
  assert.equal(a.reply.original.digest, original);
  assert.equal(a.reply.mode, "forensic");
  assert.deepEqual(a.reply.rows, f.stored);
  assert.equal(a.reply.blocked, true);
  assert.equal(a.events.at(-1).moment, "after-wake");
  assert.equal(digest(a.reply.memory), r.source.commitment);
  assert.equal(r.cleaned, true);
  return r;
}

export function drills() {
  const d = json("evidence/d/drill.json"),
    r = json("evidence/d/refused.json");
  const ui = check(json("evidence/d/browser.json"), model("evidence/a/model"));
  assert(ui.controller.resume);
  assert.deepEqual(d.exit, [null, "SIGKILL"]);
  assert(
    d.reconciled &&
      d.allocated.port.machine === d.allocated.machine &&
      d.allocated.disks.length &&
      d.allocated.point &&
      d.allocated.network,
  );
  assert(
    read("evidence/d/drill.log").includes(
      "Inventory empty " + d.allocated.session,
    ),
  );
  assert(read("evidence/d/drill.log").includes("Inventory empty " + r.session));
  assert(read("evidence/d/ui.log").includes("PASS live browser"));
  assert.deepEqual(d.rejected, [1, null]);
  assert.equal(r.original, r.source.machine);
  assert.equal(r.original, d.unchanged);
  assert.equal(r.session, d.session);
  assert.equal(r.seed, 31);
  assert.equal(r.trials.length, 5);
  assert.equal(elect(r.trials), null);
  const { proposals } = json("evidence/a/model/patch.json");
  const plans = strategies([proposals[0], proposals[2]]);
  assert.equal(r.proposal, digest(plans));
  const f = fixture(r.seed);
  for (const [i, t] of r.trials.entries()) {
    assert.equal(t.name, plans[i].name);
    assert.equal(t.failed, failures(t.observed, r.seed));
    assert.deepEqual(
      t.reasons,
      assess(t, state(f.stored), state(f.released), r.diagnosis, r.seed),
    );
    assert(t.reasons.length > 0);
  }
  assert.equal(r.gateway.accepted, d.pending);
  assert(r.gateway.samples.every((s) => s[3] === 202 && s[4] === 1));
  assert.equal(
    r.queueDigest,
    digest(
      Array.from({ length: d.pending }, (_, i) => input(BASE + i + 1, r.seed)),
    ),
  );
  assert(!r.promotion && !r.winner);
  return d;
}
