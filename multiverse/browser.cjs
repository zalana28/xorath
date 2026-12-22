const { chromium } = require("playwright");
const { pathToFileURL } = require("node:url");
const assert = require("node:assert/strict");
const path = require("node:path");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  try {
    for (const width of [1440, 1024, 390, 320]) {
      const page = await browser.newPage({
        viewport: { width, height: 960 },
        reducedMotion: "reduce",
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      await page.goto(pathToFileURL(path.resolve(process.argv[2])).href);
      await page.evaluate(() => document.fonts.ready);
      await page.context().setOffline(true);
      assert.equal(await page.locator(".cell:enabled").count(), 100);
      assert.equal(await page.locator(".cell.pass").count(), 80);
      assert.equal(await page.locator(".cell.err").count(), 20);
      assert.equal(
        await page.evaluate(() => document.body.scrollWidth > innerWidth),
        false,
      );
      if (process.env.SHOTS)
        await page.screenshot({
          path: path.join(process.env.SHOTS, "observatory-" + width + ".png"),
          fullPage: true,
        });
      const q = page.locator("#quantity");
      assert.match(
        await page.locator("#outcome").textContent(),
        /Accepted .*224 records/,
      );
      await q.fill("2");
      await page.locator("#simulate").click();
      assert.match(
        await page.locator("#outcome").textContent(),
        /Rejected .*223 records/,
      );
      await q.fill("0");
      assert.match(
        await page.locator("#outcome").textContent(),
        /whole number/,
      );
      await page.locator("#winner").click();
      assert.equal(await page.locator("#branch").inputValue(), "3");
      assert.match(
        await page.locator("#inspect h3").textContent(),
        /Perceptron/,
      );
      await page.locator("#supply").selectOption({ index: 19 });
      assert.equal(await page.locator("#record").inputValue(), "801");
      await page.locator("#branch").selectOption("1");
      await page.locator("#jump").click();
      assert.equal(await page.locator("#number").textContent(), "777");
      await page.locator("#record").press("ArrowLeft");
      assert.equal(await page.locator("#number").textContent(), "776");
      await page.locator("#play").click();
      await page.waitForTimeout(560);
      await page.locator("#play").click();
      assert((await page.locator(".cell:enabled").count()) < 100);
      await page.locator("#progress").press("End");
      await page.locator(".cell:enabled").last().click();
      assert.equal(await page.locator("#branch").inputValue(), "96");
      assert.deepEqual(errors, []);
      console.log(
        "PASS",
        width,
        "no overflow or browser errors, replay + rewind + restock + selection",
      );
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
