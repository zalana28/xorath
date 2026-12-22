import { readFileSync, writeFileSync } from "node:fs";
import { load } from "./verify.mjs";
import { json } from "./audit.mjs";
import { pathToFileURL } from "node:url";
export function render(runs) {
  const models = {
    A: json("evidence/a/model/patch.json"),
    B: json("evidence/b/model/patch.json"),
  };
  const read = (f) => readFileSync(f, "utf8");
  return read("report.html")
    .replace("/*FONTS*/", () => read("font.css"))
    .replace("/*RECORDS*/null", () =>
      JSON.stringify({
        runs,
        models,
        fault: json("evidence/stale.json"),
      }).replaceAll("<", "\\u003c"),
    )
    .replace(
      "<!--LICENSE-->",
      () => "<!--" + read("OFL.txt").replaceAll("--", "- -") + "-->",
    );
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  writeFileSync(process.argv[2], render(await load()), { flag: "wx" });
