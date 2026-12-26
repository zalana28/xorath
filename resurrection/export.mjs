import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { checkCohort } from "./judge.mjs";
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
export function render() {
  const runs = {};
  for (const name of ["eight", "chaos", "blackout", "none"]) {
    const get = (f) => read("evidence/" + name + "/" + f);
    const r = (runs[name] = {});
    for (const key of [
      "cohort",
      "intent",
      "journal",
      "closed",
      ...(name === "none" ? [] : ["independent-request", "transcript"]),
      ...(name === "blackout" ? ["watchdog"] : []),
    ]) {
      r[key] = JSON.parse(get(key + ".json"));
    }
    r.events = get("events.jsonl")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    checkCohort(r.cohort, r.journal);
  }
  const data = JSON.stringify(runs).replaceAll("<", "\\u003c");
  const css = read("../immortal/font.css");
  assert(!/<\/style/i.test(css));
  return read("replay.html")
    .replace("<!--FONT-->", () => "<style>" + css + "</style>")
    .replace(
      "<!--OFL-->",
      () => "<!--\n" + read("../immortal/OFL.txt") + "\n-->",
    )
    .replace("<!--DATA-->", () => data);
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  assert(
    process.argv[2],
    "choose a new HTML output path outside resurrection/",
  );
  writeFileSync(process.argv[2], render(), { flag: "wx" });
}
