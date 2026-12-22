import { verifyBatch } from "../src/batchEvidence.ts";
import { readFileSync } from "node:fs";
import { verify } from "../src/evidence.ts";
if (!process.argv[2]) throw Error("Pass a downloaded evidence JSON file");
const data = JSON.parse(readFileSync(process.argv[2], "utf8"));
if (data.record.version === "forkline-batch-1") verifyBatch(data);
else verify(data);
console.log(
  "Verified:",
  data.record.id,
  data.record.result.kind,
  data.record.platform,
  data.sha256,
);
