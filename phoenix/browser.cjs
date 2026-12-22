const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const { readFileSync } = require("node:fs");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  try {
    for (const width of [320, 375, 768, 1024, 1440]) {
      const p = await browser.newPage({
        viewport: { width, height: 940 },
        reducedMotion: "reduce",
      });
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      p.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      await p.context().setOffline(true);
      await p.goto(pathToFileURL(resolve(process.argv[2])).href);
      await p.evaluate(() => document.fonts.ready);
      const lanes = p.locator(".lane");
      assert.equal(await lanes.count(), 6);
      assert.equal(
        await p.locator("#list button").count(),
        Number(process.argv[3] || 20),
      );
      async function layout() {
        assert.equal(
          await p.evaluate(() => document.body.scrollWidth > innerWidth),
          false,
        );
      }
      await layout();
      await lanes.nth(2).focus();
      await p.keyboard.press("Enter");
      assert.match(
        await p.locator("#detail").innerText(),
        /1000 incorrect stored payments/,
      );
      await lanes.nth(3).click();
      assert.match(await p.locator("#detail").innerText(), /50 of 50/);
      if (width > 920) await p.locator("#list button").last().click();
      else
        await p
          .locator("#pick")
          .selectOption({ index: Number(process.argv[3] || 20) - 1 });
      assert.match(
        await p.locator("#detail").innerText(),
        /Both checks passed/,
      );
      await p.locator("summary").first().click();
      await p.locator("summary").nth(1).click();
      assert.match(
        await p.locator("#patch").innerText(),
        /UPDATE payments SET total/,
      );
      assert.match(
        await p.locator("#forensic").innerText(),
        /rejected a write/,
      );
      await layout();
      const [download] = await Promise.all([
        p.waitForEvent("download"),
        p.locator("#download").click(),
      ]);
      const r = JSON.parse(readFileSync(await download.path()));
      assert.equal(r.final.count, 110002);
      assert.equal(r.final.digest, r.routes.at(-1).digest);
      assert.match(
        await p.locator("#headline").innerText(),
        new RegExp("run " + r.seed),
      );
      assert.deepEqual(errors, []);
      console.log(
        width,
        "offline, actions, keyboard, export and layout passed",
      );
      await p.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
