import assert from "node:assert/strict";
import { connect } from "virtax";
import { randomUUID } from "node:crypto";
import { writeFileSync, mkdirSync } from "node:fs";
import { lab } from "./virtax.mjs";
assert(
  process.env.FORKLINE_LAB === "isolated" &&
    process.env.FORKLINE_ALLOW_VIRTAX === "yes",
);
const id = "xr9-" + randomUUID();
const dir = "runs/import-" + id;
mkdirSync(dir, { recursive: true, mode: 0o700 });
const save = (name, body) =>
  writeFileSync(dir + "/" + name + ".json", JSON.stringify(body) + "\n", {
    flush: true,
    mode: 0o600,
  });
const c = await connect();
const x = lab(c, id, "csv");
try {
  console.log("BENCHMARK", dir);
  const result = await x.benchmark((obj) => console.log(JSON.stringify(obj)));
  save("result", result);
  console.log("capture + recovery ms", result.captureMs, result.resumeMs);
  for (const r of result.controls) console.log(r.mode, r.us);
} finally {
  try {
    save("closed", await x.teardown());
  } finally {
    await c.close();
  }
}
