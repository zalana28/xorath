const { chromium, webkit } = require("playwright"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
(async () => {
  for (const [engine, options] of [
    [chromium, {}],
    ...(process.env.XR_WEBKIT
      ? [[webkit, { executablePath: process.env.XR_WEBKIT }]]
      : []),
  ]) {
    const browser = await engine.launch(options);
    try {
      const page = await browser.newPage({
        viewport: { width: 1380, height: 940 },
        reducedMotion: "reduce",
      });
      page.setDefaultTimeout(4500);
      const errors = [];
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("request", (r) => {
        if (/^https?:/.test(r.url())) errors.push(r.url());
      });
      await page.goto(
        "file://" + (process.argv[2] || __dirname + "/index.html"),
      );
      await page.evaluate(() => document.fonts.ready);
      const get = (s) => page.locator(s),
        click = (s) => get(s).click(),
        body = (s) => get(s).innerText();
      const data = JSON.parse(await get("#records").textContent());
      const fits = async () =>
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          await body("h1"),
        );
      if (errors.length) throw Error(errors.join(" | "));
      const screen = async (id) => {
        if (engine === chromium && process.env.XR_SHOTS)
          await page.screenshot({
            fullPage: true,
            path: process.env.XR_SHOTS + "/" + id + ".png",
          });
      };
      await screen("wide");
      assert.match(await body("#detail"), /Same rows/);
      for (const n of Object.keys(data)) {
        await get("#run").selectOption(n);
        for (let i = 0; i < data[n].cohort.branches.length; i++) {
          await click('[data-index="' + i + '"]');
          const b = data[n].cohort.branches[i];
          assert.deepEqual(JSON.parse(await get("#json").textContent()), b);
          const codes = await get(
            "#detail tbody td:nth-child(2)",
          ).allTextContents();
          assert.deepEqual(
            codes,
            b.reply?.result.trace.map((x) => String(x.status)) || [],
          );
        }
        const [dl] = await Promise.all([
          page.waitForEvent("download"),
          click("#export"),
        ]);
        assert.deepEqual(JSON.parse(fs.readFileSync(await dl.path())), data[n]);
      }
      await get("#run").selectOption("eight");
      await click("[data-view=crash]");
      for (let i = 0; i < 12; i++) {
        await click('[data-cut="' + i + '"]');
        const row = JSON.parse(await get("#json").textContent());
        assert.equal(
          row.exit.cut,
          data.eight.events.filter((s) => s.signal === "SIGKILL")[i].cut,
        );
        assert.equal(row.takeover.epoch, row.exit.epoch + 1);
      }
      await click("#play");
      await page.waitForTimeout(3210);
      await click("#play");
      assert.equal(await body("#position"), "2 / 12");
      await get("#slider").focus();
      await page.keyboard.press("ArrowRight");
      assert.equal(await body("#position"), "3 / 12");
      await click("#back");
      await click("#next");
      await click("#blackout summary");
      assert.match(await body("#watch"), /2.658/);
      await screen("cuts");
      await click("[data-view=why]");
      for (const [i, amt] of ["163.76", "781.90", "781.90"].entries()) {
        await click('[data-mode="' + i + '"]');
        assert((await body("#metric")).includes(amt));
      }
      await screen("vm");
      for (const [width, height] of [
        [1024, 768],
        [850, 440],
        [768, 1024],
        [430, 880],
        [375, 820],
        [320, 680],
      ]) {
        await page.setViewportSize({ width, height });
        for (const tab of ["compare", "why", "crash"]) {
          await click("[data-view=" + tab + "]");
          await fits();
          if (width === 375) await screen(tab + "375");
          if (tab === "compare") {
            for (const n of Object.keys(data)) {
              await get("#run").selectOption(n);
              await fits();
              await click("#list button:last-child");
              await fits();
            }
            await get("#run").selectOption("eight");
          }
        }
      }
      await get("#raw summary").click();
      await fits();
      console.log(engine.name(), errors);
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
