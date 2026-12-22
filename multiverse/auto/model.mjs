import {
  createWriteStream,
  renameSync,
  existsSync,
  rmSync,
  createReadStream,
} from "node:fs";
import { readFile } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const spec = JSON.parse(
  await readFile(new URL("evidence/model.json", import.meta.url)),
);
const dest = process.argv[2];
assert(dest && !existsSync(dest), "Choose a new GGUF output path");
const temp = dest + "." + process.pid + ".part";
try {
  const r = await fetch(
    "https://huggingface.co/" +
      spec.name +
      "/resolve/" +
      spec.revision +
      "/" +
      spec.file,
  );
  assert(r.ok, "Model download failed");
  await pipeline(r.body, createWriteStream(temp, { flags: "wx", mode: 0o600 }));
  const sum = createHash("sha256");
  for await (const chunk of createReadStream(temp)) sum.update(chunk);
  assert.equal(sum.digest("hex"), spec.sha256);
  renameSync(temp, dest);
  console.log("Model checksum verified", spec.sha256);
} finally {
  rmSync(temp, { force: true });
}
