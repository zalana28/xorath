import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
let stopping = false,
  child;
for (const sig of ["SIGINT", "SIGTERM"])
  process.on(sig, () => {
    stopping = true;
    child?.kill("SIGTERM");
  });
while (!stopping) {
  child = spawn(
    process.execPath,
    [
      fileURLToPath(new URL("bridge.mjs", import.meta.url)),
      ...process.argv.slice(2),
    ],
    { stdio: "inherit" },
  );
  await once(child, "exit");
  child = null;
  if (!stopping) await sleep(1500);
}
