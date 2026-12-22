import { readFileSync, createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { moduleText, statement, extract } from "../immortal/policy.mjs";
import { prompt } from "./plans.mjs";
const { getLlama, LlamaChatSession } =
  await import("../immortal/node_modules/node-llama-cpp/dist/index.js");
const path = process.argv[2],
  sha = createHash("sha256");
for await (const chunk of createReadStream(path)) sha.update(chunk);
const modelHash = sha.digest("hex");
assert.equal(modelHash, JSON.parse(readFileSync("model.json")).sha256);
let raw = "";
for await (const chunk of process.stdin) raw += chunk;
const input = JSON.parse(raw);
assert.deepEqual(Object.keys(input), ["terms", "code", "failures"]);
const llama = await getLlama({ gpu: false, build: "never" });
const model = await llama.loadModel({ modelPath: path });
const ctx = await model.createContext({ contextSize: 2048, threads: 5 });
const attempts = [],
  sets = [];
try {
  for (let v = 0; v < 3; v++) {
    const expressions = [];
    for (let i = 0; i < 4; i++) {
      for (let k = 0; k < 6; k++) {
        const question =
          prompt(input, i, v) +
          (k
            ? "\nUse only a single short arithmetic expression. No formatting."
            : "");
        const sequence = ctx.getSequence();
        try {
          const session = new LlamaChatSession({
            contextSequence: sequence,
            systemPrompt:
              "You write billing code. Follow the requested output format. No Markdown.",
          });
          const reply = await session.prompt(question, {
            temperature: !v && !k ? 0 : 0.15 + v * 0.08,
            maxTokens: 90,
            seed: 41 + v * 11 + k,
          });
          const expr = extract(i, reply);
          const a = { v, i, k, question, reply, expr };
          attempts.push(a);
          try {
            if (i < 2) moduleText(i, expr);
            else statement(i % 2, expr);
          } catch {
            a.rejected = true;
            continue;
          }
          expressions.push(expr);
          break;
        } finally {
          sequence.dispose();
        }
      }
      if (expressions.length !== i + 1) {
        process.send({ error: "No valid expression", attempts });
        throw Error("No valid expression");
      }
    }
    sets.push(expressions);
  }
  process.send({ modelHash, attempts, sets });
} finally {
  await ctx.dispose();
  await model.dispose();
  await llama.dispose();
}
