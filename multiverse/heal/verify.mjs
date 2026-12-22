import { readFileSync } from "node:fs";
import { open } from "./evidence.mjs";
import { digest } from "./supervisor.mjs";
const key = readFileSync(
  process.argv[2] ?? new URL("evidence/issuer.pem", import.meta.url),
  "utf8",
);
const p = open(
  readFileSync(process.argv[3] ?? new URL("evidence/report.json", import.meta.url)),
  key,
);
console.log("Verified issuer PEM SHA-256", digest(key));
for (const name of ["notes", "inbox"]) {
  const run = p[name];
  console.log(
    name,
    run.host.point,
    run.trials.length,
    "restores, original VM recovered",
    run.applied.machine,
    "records",
    run.applied.data.count,
  );
}
console.table(p.nginx.results);
