#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { supervise } from "./supervisor.mjs";
const manifest = process.argv[2];
if (!manifest) throw Error("Usage: node watch.mjs path/to/service.json");
const path = resolve(manifest),
  stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => stop.abort());
const service = await supervise(
  JSON.parse(readFileSync(path)),
  dirname(path),
  (event) => console.log(JSON.stringify({ at: new Date(), ...event })),
);
try {
  await service.watch(stop.signal);
} finally {
  await service.close();
}
