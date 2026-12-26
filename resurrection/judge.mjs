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
  assert.equal(manifest.version, "9.0.0");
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
  console.log("XØRATH v9  ·  signed operator archive verified");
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
