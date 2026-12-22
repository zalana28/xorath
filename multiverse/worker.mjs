import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { hash, orders, execute } from "./models.mjs";
import { inject } from "./chaos.mjs";
function send(name, value) {
  fs.writeFileSync(name + ".tmp", JSON.stringify(value));
  fs.renameSync(name + ".tmp", name);
}
const read = (f) => JSON.parse(fs.readFileSync(f));
try {
  const { checkpoint } = read("input.json");
  const base = await import("./base.mjs");
  const prefix = execute(orders(0).slice(0, checkpoint), 0, 777, base.accept);
  const nonce = randomUUID();
  send("paused", { prefix: hash(prefix), commitment: hash(nonce) });
  while (!fs.existsSync("resume")) await wait(70);
  const { scenario, fault, id } = read("plan");
  const policy = await import("./policy.mjs");
  const start = performance.now(),
    cpuStart = process.cpuUsage();
  const { stock, evidence, pressure } = await inject(fault, prefix.at(-1)[0]);
  const trace = prefix.concat(
    execute(orders(scenario), checkpoint, stock, policy.accept),
  );
  if (pressure && pressure.at(-1) !== 7) throw Error("Memory probe");
  const cpu = process.cpuUsage(cpuStart);
  send("result", {
    id,
    nonce,
    evidence,
    trace,
    code: hash(fs.readFileSync("policy.mjs", "utf8")),
    ms: performance.now() - start,
    cpu: cpu.user + cpu.system,
    rss: process.memoryUsage().rss,
  });
} catch (e) {
  send("failure", String(e.stack));
}
setInterval(() => {}, 60000);
