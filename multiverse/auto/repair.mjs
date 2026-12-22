import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { inspect, patch, failures, hash } from "./guard.mjs";
import assert from "node:assert/strict";
import { variants } from "./search.mjs";
const [folder, dir, modelPath] = process.argv.slice(2);
if (!modelPath) throw Error("node repair.mjs PROJECT NEW_OUTPUT MODEL.gguf");
const read = (f) => readFileSync(join(folder, f), "utf8");
const contract = JSON.parse(read("contract.json"));
assert(/^[a-zA-Z0-9_-]+\.mjs$/.test(contract.source));
const source = read(contract.source);
const tests = JSON.parse(read("holdout.json"));
const before = await failures(source, contract.examples);
assert(before.length, "No visible failure");
mkdirSync(dir);
const save = (file, content) =>
  writeFileSync(join(dir, file), content, { flag: "wx" });
const { loadModel, promptFor } = await import("./infer.mjs");
const model = await loadModel(modelPath);
const attempts = [];
let feedback = before.slice(0, 4);
try {
  for (let i = 0; i < 4; i++) {
    const prompt = promptFor(source, contract, feedback);
    const reply = await model.propose(prompt, i);
    const entry = { prompt, reply };
    attempts.push(entry);
    let code;
    try {
      code = patch(source, reply);
    } catch {
      entry.rejected = "syntax or policy";
      feedback = {
        error:
          "Invalid expression. Only a single arithmetic return statement allowed.",
      };
      continue;
    }
    entry.evaluated = [];
    let best = null,
      winner = null;
    for (const v of variants(source, code)) {
      const sha256 = hash(v.code);
      if (entry.evaluated.some((x) => x.sha256 === sha256)) continue;
      const errors = await failures(v.code, contract.examples);
      const check = { sha256, rule: v.rule, failed: errors.length };
      entry.evaluated.push(check);
      if (best === null || errors.length < best.length) best = errors;
      if (errors.length) continue;
      winner = v;
      break;
    }
    console.log(
      "Proposal",
      i + 1,
      reply.slice(0, 120),
      "best failure count",
      best.length,
    );
    if (!winner) {
      feedback = {
        last: reply.slice(0, 140),
        errors: best.slice(0, 3),
        instruction:
          "Use a different formula. Avoid premature division and fractional rounding errors.",
      };
      continue;
    }
    code = winner.code;
    entry.rule = winner.rule;
    entry.sha256 = hash(code);
    const unseen = await failures(code, tests);
    assert.equal(unseen.length, 0, "Independent holdout failed, aborting");
    save("repair.mjs", code);
    save(
      "repair.diff",
      "--- a/" +
        contract.source +
        "\n+++ b/" +
        contract.source +
        "\n@@ -1," +
        source.trimEnd().split("\n").length +
        " +1," +
        code.trimEnd().split("\n").length +
        " @@\n" +
        source
          .trimEnd()
          .split("\n")
          .map((l) => "-" + l + "\n")
          .join("") +
        code
          .trimEnd()
          .split("\n")
          .map((l) => "+" + l + "\n")
          .join(""),
    );
    save(
      "receipt.json",
      JSON.stringify(
        {
          source: hash(source),
          output: hash(code),
          before,
          attempts,
          visible: contract.examples.length,
          private: tests.length,
        },
        null,
        2,
      ),
    );
    console.log("Accepted", inspect(source).name, hash(code));
    break;
  }
  if (
    !attempts.at(-1).sha256 ||
    attempts.at(-1).failed ||
    attempts.at(-1).rejected
  )
    throw Error("No validated fix");
} finally {
  await model.close();
}
