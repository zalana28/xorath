import fs from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { join } from "node:path";
const root = process.cwd(),
  digest = (b) => createHash("sha256").update(b).digest("hex");
function publish(name, value) {
  const file = join(root, name);
  fs.writeFileSync(file + ".tmp", JSON.stringify(value));
  fs.renameSync(file + ".tmp", file);
}
function files(dir = ".", prefix = "", result = Object.create(null)) {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, item.name),
      key = prefix + item.name;
    if (item.isDirectory()) files(path, key + "/", result);
    else if (item.isFile() && fs.statSync(path).size <= 4194304)
      result[key] = digest(fs.readFileSync(path));
    else throw Error("Unsupported artifact " + key);
  }
  return result;
}
function snapshot(value) {
  return JSON.parse(
    JSON.stringify(value, (_, v) => {
      if (
        ["undefined", "function", "symbol"].includes(typeof v) ||
        (typeof v === "number" && !Number.isFinite(v))
      )
        throw Error("Expected finite JSON values");
      return v;
    }),
  );
}
try {
  const { rows, checkpoint, local } = JSON.parse(fs.readFileSync("input.json"));
  fs.mkdirSync("artifacts");
  process.chdir("artifacts");
  const state = {},
    trace = [];
  let size = 0;
  async function execute({ step }, start, end) {
    if (typeof step !== "function") throw Error("Missing step export");
    for (let i = start; i < end; i++) {
      const logs = [];
      const output = await step(rows[i], state, {
        record: i + 1,
        log: (value) => logs.push(snapshot(value)),
      });
      const entry = snapshot({
        record: i + 1,
        output,
        state,
        logs,
        files: files(),
      });
      size += Buffer.byteLength(JSON.stringify(entry)) + 1;
      if (size > 750000) throw Error("Trace exceeds 750000 bytes");
      trace.push(entry);
    }
  }
  await execute(await import("./base.mjs"), 0, checkpoint);
  const nonce = randomUUID(),
    prefix = digest(JSON.stringify(trace));
  publish("paused", { commitment: digest(nonce), prefix });
  if (!local) while (!fs.existsSync(join(root, "resume"))) await sleep(60);
  await execute(await import("./branch.mjs"), checkpoint, rows.length);
  publish("result", { trace, nonce, prefix });
} catch (err) {
  publish("failure", String(err.message));
}
if (!fs.existsSync(join(root, "local"))) setInterval(() => {}, 60000);
