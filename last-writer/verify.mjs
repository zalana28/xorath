import assert from "node:assert/strict";
import { readFileSync, readdirSync, globSync } from "node:fs";
import { verify, createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import {
  json,
  verifyRace,
  verifyProspective,
  verifyLearned,
  verifyLoss,
  summary,
} from "./audit.mjs";
import { digest } from "../immortal/policy.mjs";
function catalog() {
  const files = {};
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : 1,
    )) {
      const f = dir === "." ? e.name : dir + "/" + e.name;
      if (
        [".git", "node_modules", "runs", ".DS_Store"].includes(e.name) ||
        f === "evidence/signature.json"
      )
        continue;
      if (e.isDirectory()) walk(f);
      else {
        assert(e.isFile());
        files[f] = createHash("sha256").update(readFileSync(f)).digest("hex");
      }
    }
  };
  walk(".");
  files["../immortal/evidence/signature.json"] = digest(
    readFileSync("../immortal/evidence/signature.json", "utf8"),
  );
  return files;
}
export { catalog };
export function signature() {
  const key = readFileSync("../immortal/evidence/issuer.pem", "utf8");
  assert.equal(
    digest(key),
    "8e3daad91623deee0fd3ab738cc21c812d88f16150df00348449584e3e93adf0",
  );
  const signed = json("evidence/signature.json");
  assert(
    verify(
      null,
      Buffer.from(JSON.stringify(signed.files)),
      key,
      Buffer.from(signed.signature, "base64"),
    ),
  );
  assert.deepEqual(catalog(), signed.files);
}
export function load() {
  const races = globSync([
    "evidence/sun/race-*.json",
    "evidence/moon/race-*.json",
  ])
    .sort()
    .map((file) => {
      const r = verifyRace(json(file));
      assert.deepEqual(r.seal, json(file.replace("/race-", "/seal-")));
      return r;
    })
    .sort((a, b) => a.policy.id - b.policy.id);
  assert.deepEqual(
    races.map((r) => r.policy.id),
    [1, 2, 3, 4, 5, 6],
  );
  const cases = races.map((r) => {
    const id = r.policy.id,
      dir = "evidence/" + (id % 2 ? "sun" : "moon") + "/";
    const follow = verifyLearned(json(dir + "learned-" + id + ".json"), r);
    assert.deepEqual(follow.seal, json(dir + "commit-" + id + ".json"));
    const logs = ["batch", "retry"].map((f) =>
      readFileSync(dir + f + ".log", "utf8"),
    );
    assert(
      logs[0].includes("LOCKED " + r.seal.plans) &&
        logs[0].includes("Inventory empty " + r.session),
    );
    assert(
      logs[1].includes("LEARNED " + id + " " + follow.seal.output) &&
        logs[1].includes("Inventory empty " + follow.session),
    );
    return { race: r, follow };
  });
  const loss = json("evidence/loss.json");
  const recovery = verifyLoss(
    loss,
    races.find((r) => r.session === loss.session),
  );
  const draw = json("evidence/prospective/policies.json");
  const log = readFileSync("evidence/prospective/future.log", "utf8");
  assert(log.includes("Draw " + JSON.stringify(draw)));
  const validation = globSync("evidence/prospective/race-*.json")
    .sort()
    .map((file) => {
      const r = verifyProspective(json(file), draw);
      assert.deepEqual(r.seal, json(file.replace("/race-", "/seal-")));
      assert(
        log.includes("LOCKED " + r.seal.plans) &&
          log.includes("Inventory empty " + r.session),
      );
      return r;
    });
  assert.deepEqual(
    validation.map((v) => v.policy.id),
    [7, 8, 9],
  );
  for (const path of [
    "sun/inventory",
    "moon/inventory",
    "after",
    "prospective/inventory",
  ]) {
    const inv = readFileSync("evidence/" + path + ".log", "utf8");
    for (const kind of [
      "machines",
      "points",
      "disks",
      "networks",
      "public ports",
    ])
      assert(inv.includes("No " + kind + "."));
  }
  const points = [
    ...validation.map((v) => v.point),
    ...cases.flatMap((c) => [c.race.point, c.follow.point]),
    loss.primary.point,
    loss.standby.point,
  ];
  const machines = [
    ...validation.flatMap((v) => v.trials.map((t) => t.machine)),
    ...cases.flatMap((c) => [
      ...c.race.trials.map((t) => t.machine),
      c.follow.trial.machine,
    ]),
    loss.primary.machine,
    loss.standby.machine,
  ];
  assert.equal(new Set(points).size, 17);
  assert.equal(new Set(machines).size, 62);
  return {
    cases,
    validation,
    loss,
    report: {
      race: summary(races),
      refit: {
        cases: cases.length,
        passed: cases.filter((c) => !c.follow.reasons.length).length,
        additionalInputs: cases.length * 128,
      },
      prospective: summary(validation),
      recovery,
      points: points.length,
      restores: machines.length,
    },
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  signature();
  console.log(JSON.stringify(load().report, null, 2));
}
