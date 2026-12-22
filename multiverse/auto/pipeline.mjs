#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  writeFileSync,
  renameSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { hash } from "./guard.mjs";
import { stage } from "./stage.mjs";
const [project, run, model] = process.argv.slice(2);
if (!model)
  throw Error("node pipeline.mjs PROJECT NEW_RUN_DIR LOCAL_MODEL.gguf");
const { live } = await import("../heal/virtax.mjs");
mkdirSync(run, { mode: 0o700 });
const receipts = join(run, "model"),
  bundle = join(run, "bundle");
const child = spawnSync(
  process.execPath,
  [
    fileURLToPath(new URL("repair.mjs", import.meta.url)),
    project,
    receipts,
    model,
  ],
  { timeout: 300000, stdio: "inherit" },
);
assert.equal(child.status, 0, "Model or independent checks failed");
await stage(project, receipts, bundle);
const evidence = await live(bundle);
const candidate = readFileSync(join(bundle, "repair.mjs"), "utf8");
assert.equal(evidence.sources["repair.mjs"], hash(candidate));
assert(
  evidence.applied.accepted &&
    evidence.applied.plan.index === 1 &&
    evidence.applied.machine === evidence.host.source,
);
assert.deepEqual(
  evidence.trials.map((r) => r.accepted),
  [false, true, true],
);
writeFileSync(join(run, "virtax.json"), JSON.stringify(evidence));
writeFileSync(join(run, "approved.tmp"), candidate);
renameSync(join(run, "approved.tmp"), join(run, "approved.mjs"));
console.log("Validated module", join(run, "approved.mjs"));
