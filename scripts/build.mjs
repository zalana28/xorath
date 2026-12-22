import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
mkdirSync(".runtime", { recursive: true, mode: 0o700 });
execFileSync(
  "c++",
  [
    "-O3",
    "-std=c++17",
    "-pthread",
    "native/engine.cpp",
    "-o",
    ".runtime/runner",
  ],
  { stdio: "inherit" },
);
execFileSync(".runtime/runner", ["selftest"]);
