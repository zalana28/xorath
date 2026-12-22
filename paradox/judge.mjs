import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { verify, file, json, lines, root } from "./verify.mjs";
import { runLive, liveFork } from "./live.mjs";
const [action = "--replay", arg, output] = process.argv.slice(2);
if (action === "--vmfork") {
  await liveFork(Number(arg || 2), resolve(output || tmpdir()));
} else if (action === "--live") {
  await runLive(Number(arg || 1), resolve(output || tmpdir()));
} else {
  assert.equal(action, "--replay");
  const summary = verify();
  const p = spawnSync("python3", [join(root, "independent.py")], {
    stdio: "inherit",
  });
  assert.equal(p.status, 0, "Independent verification failed");
  const data = {
    summary,
    forks: ["two", "eight"].map((name) => json("python/" + name)),
    runs: summary.restores.map((r) => {
      const base = "a/px-b" + String(r.count).padStart(2, "0") + "/";
      return { ...json(base + "result"), events: lines(base + "events") };
    }),
    loss: json("outer/host"),
    parts: json("outer/split2-c"),
    double: json("outer/double2-b"),
    studies: ["cap", "tier", "refund"].map((f) => {
      const dir = "b/study-" + f + "/";
      const frozen = json(dir + "frozen");
      return { ...frozen, results: frozen.cases.map((c) => json(dir + c.id)) };
    }),
  };
  const html = file("review.html")
    .toString()
    .replace("/*FONT*/", () => file("../immortal/font.css").toString())
    .replace("/*DATA*/", () => JSON.stringify(data).replaceAll("<", "\\u003c"));
  const path = resolve(
    arg || join(tmpdir(), "xorath-paradox-" + Date.now() + ".html"),
  );
  writeFileSync(path, html, { flag: "wx" });
  console.log("Verified replay", path);
}
