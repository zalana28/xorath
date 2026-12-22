const { chromium } = require("playwright");
const { pathToFileURL } = require("node:url");
const { resolve, join } = require("node:path");
const { readFileSync } = require("node:fs");
const assert = require("node:assert/strict");
const [, , pagePath, shots] = process.argv;
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  try {
    for (const width of [1440, 320, 375, 768, 1024]) {
      const page = await browser.newPage({
        viewport: { width, height: 940 },
        offline: true,
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      page.on("request", (r) => {
        if (/^https?:/.test(r.url())) errors.push(r.url());
      });
      page.setDefaultTimeout(3500);
      await page.goto(pathToFileURL(resolve(pagePath)).href);
      await page.evaluate(() => document.fonts.ready);
      const check = async (name) => {
        const bounds = await page.evaluate(() => [
          document.documentElement.scrollWidth,
          innerWidth,
        ]);
        assert(
          bounds[0] <= bounds[1],
          name + " at " + width + " overflows " + bounds,
        );
        if (shots)
          await page.screenshot({
            path: join(shots, name + width + ".png"),
            fullPage: true,
          });
      };
      assert.equal(
        await page.locator("#cells button").count(),
        100,
        errors.join(" "),
      );
      await page.locator("#cells button").nth(41).click();
      assert.match(await page.textContent("#selected"), /^Restore 42 /);
      assert.match(await page.textContent("#details"), /403 · STALE_OWNER/);
      await check("shot");
      await page.selectOption("#size", "1");
      assert.equal(await page.locator("#cells button").count(), 8);
      await page.click("#play");
      await page.click("#play");
      await page.press("#cursor", "Home");
      assert.equal(await page.textContent("#balance"), "100,000");
      await page.press("#cursor", "End");
      assert.equal(await page.textContent("#balance"), "65,000");
      await page.click("[data-view=forks]");
      assert.equal(await page.locator("#py-list button").count(), 8);
      assert.match(await page.textContent("#py-title"), /Served/);
      await check("python");
      await page.locator("#py-list button[aria-pressed=false]").first().click();
      assert.match(await page.textContent("#py-title"), /Rejected/);
      await page.selectOption("#py-size", "0");
      assert.equal(await page.locator("#py-list button").count(), 2);
      await page.click("[data-view=failures]");
      await page.selectOption("#part", "4");
      assert.match(await page.textContent("#windows"), /Blocked requests10/);
      await check("quorum");
      await page.click("[data-view=questions]");
      await page.selectOption("#policy", "10");
      await page.click("#ask");
      assert.match(await page.textContent("#answer"), /Only rule/);
      await check("choices");
      await page.click("#silent");
      assert.match(await page.textContent("#answer"), /withheld/);
      const done = page.waitForEvent("download");
      await page.click("#download");
      const data = JSON.parse(readFileSync(await (await done).path()));
      assert.equal(data.runs[3].ghosts.length, 100);
      assert.equal(data.studies.length, 3);
      assert.deepEqual(errors, []);
      console.log(width + "px offline replay, controls and export passed");
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
