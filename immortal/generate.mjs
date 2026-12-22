import { extract } from "./policy.mjs";
import { getLlama, LlamaChatSession } from "node-llama-cpp";
import {
  readFileSync,
  writeFileSync,
  createReadStream,
  mkdirSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { jobs, statement, moduleText, compile } from "./policy.mjs";
import assert from "node:assert/strict";
const [modelPath, out, observedPath] = process.argv.slice(2);
const observed = observedPath ? JSON.parse(readFileSync(observedPath)) : null;
const spec = JSON.parse(readFileSync("model.json"));
const hash = createHash("sha256");
for await (const chunk of createReadStream(modelPath)) hash.update(chunk);
assert.equal(hash.digest("hex"), spec.sha256);
mkdirSync(out);
const llama = await getLlama({ gpu: false, build: "never" });
const model = await llama.loadModel({ modelPath });
const ctx = await model.createContext({ contextSize: 2048, threads: 5 });
const attempts = [],
  proposals = [];
try {
  for (let variant = 0; variant < 4; variant++) {
    const expressions = [];
    for (let i = 0; i < 4; i++) {
      const [name, args, contract] = jobs[i % 2];
      const broken = observed
        ? observed.code[name]
        : readFileSync("broken/" + name + ".mjs", "utf8");
      let hint = "";
      for (let k = 0; k < 6; k++) {
        const prompt =
          (i < 2
            ? "Fix the following incorrect JavaScript code.\n" +
              broken +
              "\nOutput only return EXPRESSION; using " +
              args +
              " and Math.ceil, Math.round or Math.floor if needed."
            : "Translate JavaScript " +
              expressions[i % 2] +
              " to SQLite to repair the " +
              name +
              " column of payments using only columns " +
              args +
              ". Use real division with decimal literals for fractions, CEIL for rounding up. No SELECT, no UPDATE. Output just the right hand side expression.") +
          "\n" +
          contract +
          "\n" +
          (observed
            ? "Observed failures [id,amount,rebate,fee,total]: " +
              JSON.stringify(observed.failures) +
              "\n" +
              [
                "Prefer a direct translation.",
                "Account for SQLite integer operands. Preserve non-integral intermediate values.",
                "Keep whole-number totals exact. Use a fractional rate when appropriate.",
                "Avoid truncation using a floating point divisor for fractional calculations.",
              ][variant]
            : [
                "",
                "When dividing in SQLite always use a .0 suffix on the denominator, e.g. 12.0. Use CEIL.",
                "Use the shortest possible expression. Avoid rounding whole-number sums.",
                "Prefer ROUND(x, 0) for total only, use 100.0 for any SQLite denominator.",
              ][variant]) +
          "\n" +
          hint;
        const s = ctx.getSequence();
        try {
          const session = new LlamaChatSession({
            contextSequence: s,
            systemPrompt:
              "You are a careful programmer. Answer with a single line of code. No commentary or Markdown.",
          });
          const reply = await session.prompt(prompt, {
            temperature: k === 0 && variant === 0 ? 0 : 0.22 + variant * 0.08,
            maxTokens: 100,
            seed: 31 + k + 10 * variant,
          });
          const expr = extract(i, reply);
          const attempt = { variant, i, k, prompt, reply, expr };
          attempts.push(attempt);
          console.log(i, k, expr);
          try {
            if (i < 2) moduleText(i, expr);
            else statement(i % 2, expr);
            expressions.push(expr);
            break;
          } catch (e) {
            hint =
              "Previous attempt " +
              reply.slice(0, 140) +
              " failed. " +
              e.message.slice(0, 110) +
              " Try again.";
            attempt.rejected = hint;
          }
        } finally {
          s.dispose();
          writeFileSync(
            out + "/attempts.json",
            JSON.stringify(attempts, null, 2),
          );
        }
      }
      assert.equal(expressions.length, i + 1, "Model syntax exhausted");
    }
    proposals.push({ expressions, ...compile(expressions) });
  }
  writeFileSync(
    out + "/patch.json",
    JSON.stringify({ spec, proposals }, null, 2),
  );
} finally {
  await ctx.dispose();
  await model.dispose();
  await llama.dispose();
}
