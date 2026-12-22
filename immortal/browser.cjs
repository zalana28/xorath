const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");
const { readFileSync } = require("node:fs");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  try {
    for (const width of [320, 375, 768, 1024, 1440]) {
      const page = await browser.newPage({
        viewport: { width, height: 940 },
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
      const layout = async () =>
        assert(
          !(await page.evaluate(() => document.body.scrollWidth > innerWidth)),
          "Overflow " + width,
        );
      await layout();
      assert.equal(await page.locator(".lane").count(), 7);
      const pick = page.locator("#pick");
      const count = await pick.locator("option").count();
      assert.equal(count, Number(process.argv[3] || 31));
      await page.locator(".lane").nth(1).focus();
      await page.keyboard.press("Enter");
      assert.match(await page.locator("#detail").innerText(), /Ledger differs/);
      await page.getByText("Inspect modules and scoped SQL").click();
      await page.locator(".lane").nth(4).click();
      assert.match(await page.locator("#source").innerText(), /WHERE id IN/);
      await page.locator("#invoice").fill("169001");
      assert.match(await page.locator("#hint").innerText(), /Unchanged/);
      assert(
        await page
          .locator("#compare")
          .evaluate((node) => node.scrollWidth <= node.clientWidth),
      );
      await page.locator("#next").click();
      assert.equal(await page.locator("#invoice").inputValue(), "169002");
      await page.locator(".forensic summary").click();
      assert.match(await page.locator("#trace").innerText(), /SIGKILL/);
      await layout();
      await page.locator("#play").click();
      await page.locator("#play").click();
      assert.match(await page.locator("#play").innerText(), /Resume/);
      await page.locator("#play").click();
      await page.locator("#labJump").click();
      assert.equal(await page.locator("#states button").count(), 5);
      await page.locator("#states button").nth(1).click();
      assert.match(await page.locator("#explain").innerText(), /staged/);
      await page.locator("#states button").last().click();
      assert.match(
        await page.locator("#explain").innerText(),
        /already active/,
      );
      await page.locator("#stress summary").click();
      assert.match(
        await page.locator("#liveproof").innerText(),
        /committedReads/,
      );
      await layout();
      await pick.selectOption({ index: 1 });
      await pick.selectOption({ index: count - 1 });
      await layout();
      const [save] = await Promise.all([
        page.waitForEvent("download"),
        page.locator("#download").click(),
      ]);
      const data = JSON.parse(readFileSync(await save.path()));
      assert.equal(
        data.seed,
        Number(
          (await pick.locator("option:checked").innerText()).match(/\d+/)[0],
        ),
      );
      assert.equal(data.forensics.reply.rows.length, 1000);
      assert.deepEqual(errors, []);
      await page.close();
      console.log(
        "PASS",
        width,
        "offline controls, comparison, SQL, export, no overflow",
      );
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
