import { readFileSync, readdirSync, lstatSync } from "node:fs";
import { createHash, verify } from "node:crypto";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { decide } from "./decide.mjs";
const root = fileURLToPath(new URL(".", import.meta.url));
const file = (p) => readFileSync(resolve(root, p));
const json = (p) => JSON.parse(file(p));
export const sha = (body) => createHash("sha256").update(body).digest("hex");
const fixtures = ["blackout", "chaos", "eight", "none"];
export function inventory() {
  const files = [
    ...[
      "page.html",
      "watch.html",
      "poster.jpg",
      "en.vtt",
      "demo.mp4",
      "demo.webm",
    ].map((file) => "../jury/recovery/" + file),
    "../immortal/font.css",
    "../immortal/OFL.txt",
    ...["launch.sh", "install.sh", "prepare.sh"].map(
      (f) => "../paradox/lab/" + f,
    ),
    ...[
      "Dockerfile",
      ".dockerignore",
      "package-lock.json",
      "package.json",
      "recorder.mjs",
    ].map((f) => "../immortal/recorder/" + f),
  ];
  function visit(dir) {
    for (const name of readdirSync(resolve(root, dir))) {
      if (
        !dir &&
        [
          "node_modules",
          "runs",
          "manifest.json",
          "manifest.sig",
          "issuer.pem",
        ].includes(name)
      )
        continue;
      if (["__pycache__", ".DS_Store"].includes(name)) continue;
      const path = dir + name;
      const stat = lstatSync(resolve(root, path));
      if (stat.isDirectory()) visit(path + "/");
      else {
        assert(stat.isFile(), "Unexpected link: " + path);
        files.push(path);
      }
    }
  }
  visit("");
  return Object.fromEntries(files.sort().map((p) => [p, sha(file(p))]));
}
export function authenticate(body, signature, publicKey) {
  assert(
    verify(null, body, publicKey, signature),
    "Invalid operator signature",
  );
  const manifest = JSON.parse(body);
  assert.equal(manifest.version, "9.1.0");
  assert.equal(manifest.base, "70a682ce089c1f53b1c86b1cbedb42ddbc0d2c9e");
  const prior = file("original/manifest.json");
  const issuer = file("original/issuer.pem");
  assert.equal(
    sha(issuer),
    "e83a38bbf715b9935f2a62f38b3d333cdacb6df23a335c9edcd9de345928f1d9",
  );
  assert(
    verify(
      null,
      prior,
      issuer,
      Buffer.from(file("original/manifest.sig").toString().trim(), "base64"),
    ),
  );
  const original = JSON.parse(prior);
  for (const [path, hash] of Object.entries(original.files)) {
    if (
      path.startsWith("evidence/") ||
      ["demo.mp4", "index.html"].includes(path)
    )
      assert.equal(
        sha(file(path)),
        hash,
        "Changed original recording: " + path,
      );
  }
  assert.deepEqual(manifest.files, inventory(), "The signed files changed");
}
export function checkCohort(raw, journal) {
  const observed = decide(raw);
  assert.deepEqual(observed, journal.state.decision);
  return observed;
}
function execute(cmd, args) {
  const child = spawnSync(cmd, args, { cwd: root, stdio: "inherit" });
  if (child.error) throw child.error;
  assert.equal(child.status, 0, cmd + " check failed");
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  authenticate(
    file("manifest.json"),
    Buffer.from(file("manifest.sig").toString().trim(), "base64"),
    file("issuer.pem"),
  );
  console.log(
    "XØRATH v9.1  ·  signed build and original operator evidence verified",
  );
  assert.deepEqual(
    readdirSync(root + "evidence", { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort(),
    fixtures,
  );
  for (const name of fixtures) {
    const folder = "evidence/" + name + "/";
    const r = json(folder + "cohort.json");
    const d = checkCohort(r, json(folder + "journal.json"));
    const intent = json(folder + "intent.json");
    const job = intent.job;
    const cohort = r;
    const completed = cohort.branches.filter((b) => !b.failure);
    const eligible = d.eligible;
    assert.equal(
      completed.length,
      job.plans.length - (job.fail === undefined ? 0 : 1),
    );
    if (job.fail !== undefined) assert(cohort.branches[job.fail].failure);
    assert.equal(
      eligible.length,
      intent.scenario === "chaos" ? 2 : intent.scenario === "none" ? 0 : 1,
    );
    if (name === "blackout")
      assert.equal(json(folder + "watchdog.json").signal, "SIGKILL");
    console.log(name.padEnd(10), r.point, " → ", d.winner?.vm || "ABSTAIN");
  }
  execute("python3", ["-B", "verify.py"]);
  execute("python3", ["-B", "verify_drills.py"]);
  for (const trial of json("drills/winter/plan.json")) {
    const dir = "drills/" + trial.name + "/";
    if (!json("drills/winter/" + trial.name + ".json").ok) continue;
    const state = json(dir + "journal.json").state;
    const raw = json(dir + "cohort.json");
    const selected = decide(
      raw,
      (state.retired || []).map((x) => x.vm),
    );
    assert.deepEqual(selected, state.decision);
    assert.equal(selected.winner.vm, state.admission);
  }
  execute(process.execPath, [
    "--test",
    ...readdirSync(root + "tests")
      .filter((n) => n.endsWith(".test.mjs"))
      .sort()
      .map((n) => "tests/" + n),
  ]);
  execute("python3", ["-B", "-m", "unittest", "discover", "-s", "tests"]);
  console.log(
    "PASS  ·  four Boxd runs, business rules, crash windows and cold-boot controls",
  );
}
