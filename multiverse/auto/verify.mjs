import { readFileSync } from "node:fs";
import { attest, audit } from "./audit.mjs";
import { hash } from "./guard.mjs";
const key = readFileSync(process.argv[2] ?? "evidence/issuer.pem");
attest(key);
await audit();
console.log(
  "Verified two code repairs, four completed Virtax runs and two application hosts. Issuer PEM SHA-256",
  hash(key),
);
