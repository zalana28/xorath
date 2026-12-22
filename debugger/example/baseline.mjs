import { writeFileSync } from "node:fs";
export function step({ order, cents }, state, { log }) {
  const tax = Math.round((cents * 7) / 100);
  state.tax = (state.tax ?? 0) + tax;
  log({ order, tax });
  writeFileSync("ledger.json", JSON.stringify(state));
  return { order, total: cents + tax };
}
