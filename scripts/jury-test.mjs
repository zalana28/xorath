import assert from "node:assert/strict";
import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const p = await b.newPage({ offline: true, reducedMotion: "reduce" });
  const errors = [];
  p.on("request", (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await p.goto(pathToFileURL("demo/index.html").href);
  const data = JSON.parse(await p.locator("#data").textContent());
  for (const width of [1440, 812, 390, 320]) {
    await p.setViewportSize({ width, height: 930 });
    const fits = async () =>
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        "Overflow at " + width,
      );
    await p.click("#investigate");
    await p.click("#reset");
    await p.locator("#roles button").nth(3).click();
    assert((await p.innerText("#receipt")).includes(data.forks[3].machine));
    await p.click("#play");
    await p.waitForTimeout(620);
    await p.click("#play");
    assert(Number(await p.inputValue("#seek")) > 0);
    await p.locator("#seek").press("End");
    assert.equal(await p.innerText("#range"), "Index 593,630");
    await fits();
    await p.click("#reset");
    await p.click("#step");
    assert((await p.innerText("#query")).includes("749,999"));
    await p.click("#measure");
    for (const [i, x] of data.workers.entries()) {
      await p.selectOption("#worker", { index: i });
      assert.equal(
        (await p.locator(".bar code").allTextContents())[2],
        (x.pooled / 1000).toFixed(2) + " s",
      );
      await fits();
    }
  }
  const download = p.waitForEvent("download");
  await p.click("#save");
  assert.deepEqual(
    JSON.parse(readFileSync(await (await download).path(), "utf8")),
    JSON.parse(readFileSync("evidence/qa/virtax-random.json", "utf8")),
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS offline replay, export, 4 widths, keyboard and three worker results without network",
  );
} finally {
  await b.close();
}
