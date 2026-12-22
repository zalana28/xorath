import { getLlama, LlamaChatSession } from "node-llama-cpp";
export async function loadModel(modelPath) {
  const llama = await getLlama({ gpu: false, build: "never" });
  const model = await llama.loadModel({ modelPath });
  const context = await model.createContext({ contextSize: 2048, threads: 6 });
  return {
    async propose(prompt, attempt) {
      const sequence = context.getSequence();
      try {
        const session = new LlamaChatSession({
          contextSequence: sequence,
          systemPrompt:
            "You fix JavaScript. Output only the corrected return statement, one line, no explanations.",
        });
        return await session.prompt(prompt, {
          maxTokens: 90,
          temperature: attempt === 0 ? 0 : 0.25,
          seed: 42 + attempt,
        });
      } finally {
        sequence.dispose();
      }
    },
    async close() {
      await context.dispose();
      await model.dispose();
      await llama.dispose();
    },
  };
}
export function promptFor(source, contract, feedback) {
  return [
    "Fix this incorrect pure function:",
    source,
    "Specification: " + contract.description,
    "Input arguments and expected values: " + JSON.stringify(contract.examples),
    "Observed failures: " + JSON.stringify(feedback),
    "Use only parameter names, numbers, arithmetic, comparisons, ternary and Math.round, Math.floor, Math.ceil, Math.min, Math.max or Math.abs. Prefer integer arithmetic before dividing to avoid floating point error. Return only: return EXPRESSION;",
  ].join("\n");
}
