// Generate a separate stock allocation workload for the live test.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2];
const source = `export function step(row,state,{log}){
  state.available ??= 777
  const accepted = state.available >= row.quantity
  if(accepted) state.available -= row.quantity
  else log('out-of-stock')
  return accepted
}`;
for (const [name, code] of Object.entries({
  "stock.jsonl": Array.from({ length: 1000 }, () =>
    JSON.stringify({ quantity: 1 }),
  ).join("\n"),
  "current.mjs": source,
  "proposed.mjs": source.replace(">=", ">"),
}))
  writeFileSync(join(dir, name), code, { flag: "wx" });
