import { incident, automatic, durability } from "./incident.mjs";
import { mkdtempSync, copyFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const dir = mkdtempSync(join(tmpdir(), "xorath-"));
try {
  copyFileSync(new URL("notes.mjs", import.meta.url), join(dir, "notes.mjs"));
  const { svc, failure } = await incident(dir);
  try {
    const monitor = await automatic(svc);
    const data = await durability(svc);
    console.log(
      JSON.stringify({ failure, monitor, data, events: svc.events }, null, 2),
    );
  } finally {
    await svc.close();
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
