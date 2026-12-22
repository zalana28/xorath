import assert from "node:assert/strict";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { verify, json } from "../paradox/verify.mjs";
import { verifyRace } from "../paradox/vmfork/validation.mjs";

const proof = verify();
const run = json("python/eight");
const { index, port } = verifyRace(run);
assert.equal(index, 4);
assert.equal(port, 31415);
assert.equal(proof.restores.at(-1).count, 100);
const records = run.branches.map(({ reply }, i) => {
  const [scoped, check, dedup] = run.plans[i];
  const won = i === index;
  const reason = won
    ? "It rejected the changed amount. Compare VM 5, which wrote the same number of rows."
    : !dedup
      ? "An exact retry created another charge. This branch inserted every request, including duplicates."
      : !scoped && !check
        ? "It missed the changed amount and treated a different tenant’s payment as a retry."
        : !scoped
          ? "A second tenant used the same reference. This branch treated a new payment as a retry."
          : "The row count matches VM 4, but this branch accepted a changed amount as a harmless retry.";
  return {
    won,
    port,
    rows: reply.result.rows.length,
    codes: reply.result.outcomes,
    reason,
  };
});
assert.equal(records[4].rows, 66);
assert.equal(records[5].rows, 66);
assert.equal(records[4].codes[1], 409);
assert.equal(records[5].codes[1], 200);
const paths = records.map((r, i) => {
  const y = i * 50 + 25;
  return `<path class="${r.won ? "winner" : ""}" d="M0 200 C51 200 46 ${y} 100 ${y}"/>`;
});
const buttons = records.map(
  (r, i) =>
    `<button type="button" class="branch${r.won ? " winner" : ""}" aria-pressed="${r.won}" aria-controls="decisions" aria-label="VM ${i}, ${r.won ? "winner, port " + port : "rejected"}"><span class="label">VM ${i}</span><span>${r.won ? "→ " + port : "Rejected"}</span></button>`,
);
const rows = [
  "Exact retry",
  "Changed amount",
  "Second tenant",
  "New charge",
  "Repeat charge",
].map((name, i) => {
  const code = records[index].codes[i];
  return `<tr><td>${name}</td><td>${code}</td><td>${code}</td></tr>`;
});
const base = "jury/paradox/";
let home = readFileSync(base + "home.html", "utf8");
for (const [marker, value] of Object.entries({
  paths: paths.join(""),
  branches: buttons.join(""),
  decisions: rows.join(""),
  records: JSON.stringify(records).replaceAll("<", "\\u003c"),
})) {
  const target = "<!--" + marker + "-->";
  assert.equal(home.split(target).length, 2);
  home = home.replace(target, () => value);
}
writeFileSync("_site/index.html", home, { flag: "wx" });
for (const file of ["fork.js", "fork.css"])
  copyFileSync(base + file, "_site/" + file);
copyFileSync(base + "watch.html", "_site/paradox/index.html");
copyFileSync(base + "demo.webm", "_site/paradox/demo.webm");
copyFileSync(base + "vmfork.png", "_site/paradox/vmfork.png");
copyFileSync("jury/paradox.mp4", "_site/paradox/paradox.mp4");
copyFileSync("jury/paradox.png", "_site/paradox/preview.png");
for (const file of ["font.css", "OFL.txt"])
  copyFileSync("immortal/" + file, "_site/" + file);
