import {
  challenge,
  workspace,
  withPlatform,
  environment,
  SHA,
  validate,
} from "../src/engine.ts";
import { benchmark } from "../src/strategy.ts";
import { seal, verify } from "../src/evidence.ts";
import { writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
const edit = validate({
  index: Number(process.env.FORKLINE_INDEX ?? 731042),
  delta: Number(process.env.FORKLINE_DELTA ?? 37),
});
const id = randomUUID(),
  events: any[] = [];
const ctx = {
  dir: workspace(),
  signal: AbortSignal.timeout(1500000),
  notify(what: string, info: any = {}) {
    const item = { at: new Date().toISOString(), what, ...info };
    events.push(item);
    console.log(JSON.stringify(item));
  },
};
const result = await withPlatform<unknown>(ctx, "virtax", async (p) =>
  process.argv.includes("--bench")
    ? benchmark(ctx, p, 46, Number(process.env.FORKLINE_SEED ?? 731042))
    : challenge(ctx, p, edit),
);
const proof = seal({
  version: "forkline-3",
  id,
  platform: "virtax",
  dataset: SHA.input,
  controller: environment(),
  events,
  result,
});
verify(proof);
writeFileSync("evidence-" + id + ".json", JSON.stringify(proof, null, 2));
console.log("Verified", id);
