import { chromium } from "playwright";
import { verify } from "../src/evidence.ts";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
assert.equal(process.env.FORKLINE_LAB, "isolated");
assert.equal(process.env.FORKLINE_ALLOW_VIRTAX, "yes");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
const dir = ".runtime/branches";
mkdirSync(dir, { recursive: true });
try {
  const p = await browser.newPage({ viewport: { width: 1500, height: 960 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  p.setDefaultTimeout(180000);
  await p.goto("http://127.0.0.1:" + (process.env.PORT || 4317));
  await p.getByLabel("Runtime", { exact: true }).selectOption("virtax");
  const btn = (name) => p.getByRole("button", { name, exact: true }).first();
  await btn("Custom").click();
  await p.getByRole("spinbutton").nth(0).fill("731042");
  await p.getByRole("spinbutton").nth(1).fill("37");
  await p.evaluate(() => {
    window.updates = [];
    const sample = () => {
      const note = document.querySelector(".receipts")?.textContent;
      if (!note?.includes("Live") || !note.includes("P50 restores confirmed"))
        return;
      const count = document.querySelectorAll(
        ".branch[data-phase=confirmed]",
      ).length;
      if (window.updates.at(-1)?.count !== count)
        window.updates.push({ count, note });
    };
    new MutationObserver(sample).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
  });
  await btn("Start investigation").click();
  await btn("Cancel run").waitFor();
  for (let i = 1; i <= 4; i++) {
    await p.waitForFunction(
      (n) =>
        window.updates.some((x) => x.count === n) ||
        document.querySelector("main [role=alert]"),
      i,
    );
    if (await p.locator("main [role=alert]").count())
      throw Error(await p.innerText("main [role=alert]"));
    await p.screenshot({ path: dir + "/stage-" + i + ".png" });
  }
  await btn("New investigation").waitFor();
  const download = p.waitForEvent("download");
  await btn("Export evidence").click();
  const proof = JSON.parse(readFileSync(await (await download).path(), "utf8"));
  verify(proof);
  const events = proof.record.events.filter(
    (e) => e.what === "Fork ready" && e.partial,
  );
  const updates = await p.evaluate(() => window.updates);
  assert.deepEqual(
    updates.map((x) => x.count),
    [0, 1, 2, 3, 4],
  );
  assert.equal(events.length, 4);
  for (const [i, e] of events.entries())
    assert(updates[i + 1].note.includes(e.machine.slice(0, 8)));
  assert.equal(proof.record.platform, "virtax");
  assert.equal(proof.record.result.answers.index, 731042);
  assert.equal(proof.record.result.answers.delta, 37);
  assert.equal(await p.innerText(".answer"), "731,042");
  assert.deepEqual(errors, []);
  await p.screenshot({ path: dir + "/answer.png" });
  writeFileSync(
    dir + "/observed.json",
    JSON.stringify(updates, null, 2) + "\n",
  );
  writeFileSync(dir + "/proof.json", JSON.stringify(proof, null, 2) + "\n");
  console.log(
    "PASS live Boxd four browser receipts, matching VM IDs, exact answer, output digests and cleanup",
  );
} finally {
  await browser.close();
}
