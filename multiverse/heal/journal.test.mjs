import { test } from "node:test";
import assert from "node:assert/strict";
import {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  copyFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { supervise, digest } from "./supervisor.mjs";
test("damaged source journal cannot overwrite either data file", async () => {
  const dir = mkdtempSync(join(tmpdir(), "xorath-inbox-"));
  let svc;
  try {
    const event = { id: "a", value: "invoice.created" };
    const journal =
      JSON.stringify({ event, digest: digest(event) }) + '\n{"truncated"';
    const index = "unrecoverable";
    writeFileSync(join(dir, "index.json"), index);
    writeFileSync(join(dir, "events.log"), journal);
    copyFileSync(
      new URL("./inbox/inbox.mjs", import.meta.url),
      join(dir, "inbox.mjs"),
    );
    svc = await supervise(
      {
        commands: ["index", "journal"].map((name) => ({
          name,
          argv: ["{node}", "inbox.mjs", name],
        })),
        checks: [{ path: "/events/a", status: 200, json: event }],
      },
      dir,
    );
    assert.equal((await svc.health()).status, 503);
    assert.equal(await svc.repair([0, 1]), false);
    assert.equal(svc.name, "index");
    assert.equal(readFileSync(join(dir, "index.json"), "utf8"), index);
    assert.equal(readFileSync(join(dir, "events.log"), "utf8"), journal);
  } finally {
    await svc?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
