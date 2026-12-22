import { verifyRace } from "./vmfork/validation.mjs";
import { readdirSync, readFileSync, lstatSync } from "node:fs";
import { createHash, verify as check } from "node:crypto";
import { fileURLToPath } from "node:url";
import { join, relative, resolve } from "node:path";
import assert from "node:assert/strict";
import { ghost, study, faultChecks, account } from "./checks.mjs";
export const root = fileURLToPath(new URL(".", import.meta.url));
export const file = (p) => readFileSync(join(root, p));
export const json = (p) => JSON.parse(file("evidence/" + p + ".json"));
export const lines = (p) =>
  file("evidence/" + p + ".jsonl")
    .toString()
    .trim()
    .split("\n")
    .map((s) => JSON.parse(s));
export function files(dir = "") {
  const paths = [];
  for (const name of readdirSync(join(root, dir)).sort()) {
    if (
      !dir &&
      ["manifest.json", "manifest.sig", "issuer.pem", ".gitignore"].includes(
        name,
      )
    )
      continue;
    const path = join(dir, name),
      stat = lstatSync(join(root, path));
    assert(!stat.isSymbolicLink());
    if (stat.isDirectory()) paths.push(...files(path));
    else {
      assert(stat.isFile());
      paths.push(path);
    }
  }
  return paths;
}
export const digest = (data) => createHash("sha256").update(data).digest("hex");
export function inventory() {
  return Object.fromEntries(files().map((p) => [p, digest(file(p))]));
}
export function authenticate(data, sig, pub) {
  assert(check(null, data, pub, sig), "Operator signature invalid");
  const manifest = JSON.parse(data);
  assert.equal(manifest.version, "8.0.0-rc.1");
  assert.deepEqual(
    inventory(),
    manifest.files,
    "Signed inventory does not match",
  );
}
export function verify() {
  authenticate(
    file("manifest.json"),
    Buffer.from(file("manifest.sig").toString().trim(), "base64"),
    file("issuer.pem"),
  );
  const seen = new Set();
  const restores = [1, 8, 32, 100].map((n) => {
    const run = "px-b" + String(n).padStart(2, "0");
    for (const role of ["a", "b"])
      assert(json(role + "/" + run + "/cleanup").empty);
    return ghost(
      json("a/" + run + "/result"),
      json("b/" + run + "/result"),
      n,
      lines("a/" + run + "/events"),
      seen,
    );
  });
  const decisions = ["cap", "tier", "refund"].flatMap((fam) => {
    const p = "b/study-" + fam + "/";
    const f = json(p + "frozen");
    for (const [src, hash] of Object.entries(f.frozen))
      assert.equal(digest(file(src + ".mjs")), hash);
    assert(json(p + "cleanup").empty);
    return study(
      f,
      json(p + "result"),
      f.cases.map((c) => json(p + c.id)),
      seen,
    );
  });
  const cuts = json("outer/cuts"),
    b = json("outer/double2-b"),
    a = json("outer/double2-a"),
    partition = json("outer/split2-c");
  faultChecks(cuts, a, b, partition);
  for (let j = 0; j < 2; j++) {
    const peer = json("outer/split2-" + ["a", "b"][j]);
    assert.deepEqual(
      peer,
      partition.map((t) => t.windows[j]),
    );
  }
  const loss = json("outer/host"),
    r = loss.proof;
  assert(loss.absent && loss.standbyPresent && loss.confirmed);
  assert.deepEqual(r, json("b/loss-retry-b/result"));
  assert(json("b/loss-retry-b/cleanup").empty);
  assert.deepEqual(r.original, json("a/loss-retry-a/original"));
  account(r.final.value, r.run, r.original.ctx.machine, r.vm);
  assert.deepEqual(r.retry.receipt, r.original.posted.receipt);
  assert(
    !r.premature &&
      r.events.length > 1 &&
      r.expired < r.settled &&
      r.expired > r.events.at(-1)[1],
  );
  assert.equal(r.fromLastPulseMs, r.settled - r.events.at(-1)[1]);
  assert.equal(r.projection.balance, 65000);
  assert.equal(seen.size, 7 + 3 * (141 + 120) + 141);
  const failed = json("failed/first-ledger");
  assert.equal(failed.balance, 70000);
  assert.deepEqual(failed.debits, [
    json("failed/initial-a/original").posted.receipt,
  ]);
  assert.equal(failed.epoch, 1);
  assert.match(
    file("evidence/failed/first-survivor.log").toString(),
    /etcd status 503/,
  );
  assert(r.interruptions.some((e) => e.error === "etcd status 503"));
  assert(
    BigInt(r.first.rev) < BigInt(r.promoted) &&
      BigInt(r.promoted) < BigInt(r.final.rev),
  );
  assert.equal(r.retry.reason, "REPLAY");
  assert.equal(r.debit.receipt.writer, r.vm);
  for (const dir of ["judge", "reinstalled", "packaged"]) {
    ghost(
      json(dir + "/a"),
      json(dir + "/b"),
      1,
      JSON.parse(file("evidence/" + dir + "/a.events")),
      seen,
    );
  }
  const prior = json("b/legacy").results;
  assert.equal(prior.length, 30);
  assert.deepEqual(
    prior.map((c) => c.id),
    decisions.map((c) => c.id),
  );
  assert.equal(prior.filter((c) => c.status === "abstained").length, 10);
  assert.equal(prior.filter((c) => c.status === "incorrect").length, 20);
  const provenance = (p) => json("provenance/" + p);
  const hosts = [
    ...provenance("hosts"),
    provenance("replacement"),
    ...provenance("clean-hosts"),
    ...provenance("packaged-hosts"),
  ];
  const usage = provenance("usage");
  assert.equal(hosts.length, 10);
  assert.equal(new Set(hosts.map((h) => h.providerIdHash)).size, 10);
  assert.deepEqual(
    hosts.map((h) => h.providerIdHash).sort(),
    usage.machines.map((m) => m.providerIdHash).sort(),
  );
  assert(
    usage.baselineMatched &&
      usage.machines.every(
        (m) =>
          m.status === "deleted" && m.currency === "usd" && m.cost_micro >= 0,
      ),
  );
  for (const key of [
    "empty-before-retirement-a",
    "empty-before-retirement-b",
    "final-inventory-b",
    "reinstalled-a",
    "reinstalled-b",
    "packaged-a",
    "packaged-b",
  ]) {
    assert.deepEqual(
      file("evidence/provenance/" + key + ".txt")
        .toString()
        .trim()
        .split("\n"),
      [
        "No machines.",
        "No disks.",
        "No networks.",
        "No points.",
        "No public ports.",
      ],
    );
  }
  const shipping = provenance("packaged");
  const instants = [
    shipping.started,
    shipping.prepared,
    shipping.writerCompleted,
    shipping.forkCompleted,
  ].map(Date.parse);
  for (let i = 1; i < instants.length; i++)
    assert(instants[i] > instants[i - 1]);
  for (const [name, sum] of Object.entries(shipping.installerHashes)) {
    assert.equal(digest(file("lab/" + name)), sum);
  }
  const forks = ["two", "eight", "packaged"].map((key, i) => {
    const f = json("python/" + key),
      seq = lines("python/" + key);
    const n = [2, 8, 2][i];
    assert.equal(f.n, n);
    assert.equal(f.n, f.branches.length);
    for (const path of ["example.py", "vmfork.py"])
      assert.equal(digest(file("vmfork/" + path)), f.sourceHashes[path]);
    assert.equal(f.before.status, 200);
    assert.equal(f.after.status, 200);
    assert.deepEqual(
      seq.map((e) => e.phase),
      ["parked", "captured", ...Array(n).fill("resumed"), "served", "verified"],
    );
    for (let i = 1; i < seq.length; i++) assert(seq[i].ms >= seq[i - 1].ms);
    assert.equal(seq[0].source, f.source);
    assert.equal(seq[1].point, f.point);
    for (const e of seq.slice(2, -2))
      assert.equal(e.vm, f.branches[e.index].vm);
    assert.equal(new Set(seq.slice(2, -2).map((e) => e.index)).size, n);
    assert.equal(seq.at(-2).receipt, f.after.receipt);
    assert.equal(seq.at(-1).winner, f.after.machine);
    for (const id of [
      f.point,
      ...f.branches.flatMap((b) => [b.vm, b.disk, b.network]),
    ]) {
      assert(!seen.has(id));
      seen.add(id);
    }
    return verifyRace(f);
  });
  const answered = decisions.filter((d) => d.answer !== null);
  const delays = b.map((t) => t.elapsed).sort((x, y) => x - y);
  return {
    restores,
    forks,
    disconnects: cuts.length,
    doubleFailures: delays.length,
    medianMs: (delays[4] + delays[5]) / 2,
    partitions: partition.length,
    lossMs: r.fromLastPulseMs,
    ai: {
      resolved: answered.length,
      firstFit: answered.filter((d) => d.first).length,
      abstained: decisions.length - answered.length,
      rawInformative: decisions.filter((d) => d.raw).length,
      probes: decisions.length * 4 * 128,
    },
  };
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  console.log(JSON.stringify(verify(), null, 2));
