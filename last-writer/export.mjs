import { readFileSync, writeFileSync } from "node:fs";
import { signature, load } from "./verify.mjs";
import { candidates } from "./plans.mjs";
import { challenge, expected } from "./judge.mjs";
signature();
const data = load();
for (const c of data.cases) {
  const r = c.race;
  c.plans = candidates(r.inference.sets);
  const want = challenge(r.policy, r.draw.nonce).map((row) =>
    expected(row, r.policy),
  );
  for (const t of r.trials)
    t.passed =
      t.observed?.filter((q, i) => q.every((v, j) => v === want[i][j]))
        .length || 0;
}
const text = (file) => readFileSync(file, "utf8");
const page = text("replay.html")
  .replace("/*FONTS*/", () => text("../immortal/font.css"))
  .replace("__DATA__", () => JSON.stringify(data).replaceAll("<", "\\u003c"))
  .replace("/*SCRIPT*/", () => text("replay.js"))
  .replace(
    "</html>",
    () => "<!--\n" + text("../immortal/OFL.txt") + "\n-->\n</html>",
  );
writeFileSync(process.argv[2] || "../last-writer.html", page, { flag: "wx" });
