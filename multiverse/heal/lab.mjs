#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { live } from "./virtax.mjs";
const [dir, file] = process.argv.slice(2);
if (!file) throw Error("node lab.mjs BUNDLE_DIRECTORY NEW_RESULT.json");
const evidence = await live(dir);
writeFileSync(file, JSON.stringify(evidence), { flag: "wx", mode: 0o600 });
console.log("Recovered", evidence.applied.machine, evidence.applied.plan);
