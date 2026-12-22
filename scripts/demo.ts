import { challenge, workspace, withPlatform } from "../src/engine.ts";
import { benchmark } from "../src/strategy.ts";
const ctx = {
  dir: workspace(),
  signal: AbortSignal.timeout(120000),
  notify: () => {},
};
const r = await withPlatform<unknown>(ctx, "local", (p) =>
  process.argv.includes("--bench")
    ? benchmark(ctx, p, 38)
    : challenge(ctx, p, { index: 731042, delta: 37 }),
);
console.log(JSON.stringify(r, null, 2));
