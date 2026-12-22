import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { stress, model, check } from "./audit.mjs";
import { load, summarize } from "./verify.mjs";
import { fixture } from "./contract.mjs";
export function pack(r, folder) {
  const plans = model(folder);
  check(r, plans);
  const f = fixture(r.seed);
  return { ...r, expected: f.released, originalCode: f.code, plans };
}
export function render(runs) {
  const read = (f) => readFileSync(f, "utf8");
  const records = {
    summary: summarize(runs),
    runs: [
      ...runs.map((r) => pack(r, "evidence/" + r.lab + "/model")),
      pack({ ...stress("outside"), lab: "d" }, "evidence/stress/outside/model"),
    ],
  };
  return read("report.html")
    .replace("/*FONTS*/", () => read("font.css"))
    .replace("/*RECORDS*/ null", () =>
      JSON.stringify(records).replaceAll("<", "\\u003c"),
    )
    .replace(
      "<!--LICENSE-->",
      () => "<!--" + read("OFL.txt").replaceAll("--", "- -") + "-->",
    );
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  writeFileSync(process.argv[2], render(load()), { flag: "wx" });
