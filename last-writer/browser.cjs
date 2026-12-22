const { chromium } = require("playwright");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  try {
    for (const width of [320, 375, 768, 1024, 1440]) {
      const page = await b.newPage({
        viewport: { width, height: 960 },
        reducedMotion: "reduce",
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      await page.context().setOffline(true);
      await page.goto(pathToFileURL(resolve(process.argv[2])).href);
      await page.evaluate(() => document.fonts.ready);
      assert.deepEqual(errors, []);
      const layout = async () =>
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          "horizontal overflow " + width,
        );
      await layout();
      const read = (id) => page.locator("#" + id).innerText();
      assert.equal(await read("stage"), "Primary destroyed");
      if (process.argv[3])
        await page.screenshot({
          path: resolve(process.argv[3], "shot" + width + ".png"),
          fullPage: true,
        });
      await page.locator("#play").click();
      assert.equal(await read("stage"), "Primary serving");
      await page.locator("#play").click();
      const knob = page.locator("#scrub");
      await knob.focus();
      await page.keyboard.press("End");
      assert.equal(await read("stage"), "All payments verified");
      assert.equal(await read("result"), "Verified on B");
      await page.locator("#prev").click();
      await page.locator("#payment").selectOption({ index: 3 });
      assert.equal(await read("result"), "Not sent");
      await page.locator("#next").click();
      assert.equal(await read("result"), "Verified on B");
      for (let k = 0; k < 6; k++) {
        await page.locator("#policy").selectOption({ index: k });
        assert.equal(await page.locator("#lanes button").count(), 7);
        await page.locator("#lanes button").nth(1).click();
        assert.equal(await read("name"), "Frozen Qwen B");
        await layout();
      }
      await page.locator("#refusal").click();
      assert.match(await read("case"), /All seven repairs were refused/);
      assert.match(await read("fix"), /Math.round/);
      for (const s of await page.locator("summary").all()) await s.click();
      await layout();
      assert.equal(await page.locator("#events tr").count(), 9);
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.locator("#download").click(),
      ]);
      const data = JSON.parse(readFileSync(await download.path()));
      assert.equal(data.loss.count, data.loss.accepted.length);
      assert.equal(data.cases.length, 6);
      assert.equal(data.validation.length, 3);
      for (let j = 0; j < 3; j++) {
        await page.locator("#trial").selectOption({ index: j });
        assert.match(await read("trialproof"), /16 healthy invoices/);
        await layout();
      }
      assert.deepEqual(errors, []);
      await page.close();
      console.log(
        "PASS",
        width,
        "offline, timeline, keyboard, 6 policies, refusal, export",
      );
    }
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
