import { readFileSync, writeFileSync, copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { failures, hash, patch } from "./guard.mjs";
import { variants } from "./search.mjs";
export async function validate(folder, receiptDir) {
  const read = (f) => readFileSync(f, "utf8");
  const contract = JSON.parse(read(join(folder, "contract.json")));
  const hidden = JSON.parse(read(join(folder, "holdout.json")));
  const raw = read(join(folder, contract.source)),
    fixed = read(join(receiptDir, "repair.mjs"));
  const receipt = JSON.parse(read(join(receiptDir, "receipt.json")));
  assert.equal(hash(raw), receipt.source);
  assert.equal(hash(fixed), receipt.output);
  const entry = receipt.attempts.at(-1);
  assert(
    [...variants(raw, patch(raw, entry.reply))].some(
      (v) => v.code === fixed && v.rule === entry.rule,
    ),
  );
  assert((await failures(raw, contract.examples)).length);
  assert.deepEqual(
    await failures(fixed, [...contract.examples, ...hidden]),
    [],
  );
  return { raw, fixed, examples: contract.examples, hidden };
}
export async function stage(folder, receiptDir, dest) {
  const { raw, fixed, examples, hidden } = await validate(folder, receiptDir);
  mkdirSync(dest);
  for (const f of ["incident.mjs", "server.mjs"])
    copyFileSync(new URL("adapter/" + f, import.meta.url), join(dest, f));
  for (const [file, content] of Object.entries({
    "cases.json": JSON.stringify({ examples, hidden }),
    "repair.mjs": fixed,
    "original.mjs": raw,
    "bundle.json": JSON.stringify({
      files: [
        "incident.mjs",
        "server.mjs",
        "cases.json",
        "repair.mjs",
        "original.mjs",
      ],
    }),
  }))
    writeFileSync(join(dest, file), content);
}
