import { createPublicKey, createPrivateKey } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { controller, seal } from "./evidence.mjs";
const [folder, keyPath, dest] = process.argv.slice(2);
if (!dest) throw Error("node sign.mjs INPUT_DIR PRIVATE_PEM NEW_DIR");
const read = (name) => JSON.parse(readFileSync(join(folder, name + ".json")));
const data = {
  format: "xorath/service-report/1",
  controller: controller(),
  notes: read("result"),
  inbox: read("inbox"),
  nginx: read("nginx"),
  sqlite: read("sqlite"),
};
const key = readFileSync(keyPath);
const report = seal(data, key);
mkdirSync(dest);
writeFileSync(
  join(dest, "issuer.pem"),
  createPublicKey(createPrivateKey(key)).export({
    type: "spki",
    format: "pem",
  }),
  { flag: "wx" },
);
writeFileSync(join(dest, "report.json"), report, { flag: "wx" });
