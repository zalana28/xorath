import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { ready } from "../src/virtax.ts";
import { verify } from "../src/evidence.ts";
import { db } from "../src/db.ts";
import { Redis } from "ioredis";
let failures = 0;
async function check(name: string, fn: () => unknown) {
  try {
    if (!(await fn())) throw Error();
    console.log("OK  ", name);
  } catch {
    failures++;
    console.error("FAIL", name);
  }
}
await check(
  "Node >=24",
  () => Number(process.versions.node.split(".")[0]) >= 24,
);
await check("Native engine", () =>
  execFileSync(".runtime/runner", ["selftest"]),
);
await check("UI export", () => existsSync("out/index.html"));
await check("PostgreSQL", () => db.query("SELECT 1"));
await db.end();
const redis = new Redis({
  host: "127.0.0.1",
  port: Number(process.env.REDIS_PORT || 6387),
  password: process.env.REDIS_PASS,
  retryStrategy: () => null,
  connectTimeout: 2000,
});
redis.on("error", () => {});
await check("Redis", async () => (await redis.ping()) === "PONG");
redis.disconnect();
for (const name of ["challenge", "benchmark"]) {
  const path = "evidence/virtax-" + name + ".json";
  if (existsSync(path))
    await check("Saved Virtax " + name, () =>
      verify(JSON.parse(readFileSync(path, "utf8"))),
    );
}
console.log(
  ready()
    ? "Live Virtax configured, connection untested"
    : "Live Virtax disabled",
);
if (failures) process.exitCode = 1;
