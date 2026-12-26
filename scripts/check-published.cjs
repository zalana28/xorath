const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const source = process.argv[2] || "_site";
const remote = source.startsWith("https://");
const base = remote ? source : pathToFileURL(resolve(source) + "/").href;
const url = (path) =>
  new URL(
    path + (!remote && (!path || path.endsWith("/")) ? "index.html" : ""),
    base,
  ).href;
const checkFit = async (p) =>
  assert(
    await p.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    p.url(),
  );
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  try {
    for (const width of [1366, 375, 320]) {
      const page = await browser.newPage({
        viewport: { width, height: 850 },
        reducedMotion: "reduce",
      });
      page.setDefaultTimeout(remote ? 30000 : 10000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      for (const path of remote ? ["v9/"] : ["", "v9/"]) {
        await page.goto(url(path));
        await page.evaluate(() => document.fonts.ready);
        await checkFit(page);
        assert.equal(await page.locator("#list .branch").count(), 8);
        await page.click('[data-index="4"]');
        assert.match(await page.innerText("#detail"), /201 → 200 → 409/);
        await page.click('[data-view="crash"]');
        assert.equal(await page.locator("[data-cut]").count(), 12);
        await page.click('[data-cut="11"]');
        assert.equal(await page.innerText("#position"), "12 / 12");
        await page.click('[data-view="why"]');
        await page.click('[data-mode="0"]');
        assert.match(await page.innerText("#metric"), /0 of 8 matches/);
        assert.equal(
          await page.locator("#film-link").evaluate((a) => a.href),
          new URL("v9/watch/", base).href,
        );
        await checkFit(page);
      }
      if (remote) await page.click("#film-link");
      else await page.goto(url("v9/watch/"));
      await page.waitForURL(url("v9/watch/"));
      const video = page.locator("video");
      await video.evaluate((v) => {
        v.muted = true;
        return v.play();
      });
      await page.waitForFunction(
        () => document.querySelector("video").currentTime > 0.1,
      );
      const media = await video.evaluate((v) => [
        v.videoWidth,
        v.videoHeight,
        v.duration,
        v.currentSrc,
      ]);
      assert.deepEqual(media.slice(0, 2), [1920, 1080]);
      assert(Math.abs(media[2] - 60) < 0.1);
      await video.evaluate((v) => {
        v.currentTime = 33;
      });
      await page.waitForFunction(() => {
        const v = document.querySelector("video");
        return !v.seeking && v.currentTime > 33.1;
      });
      await video.evaluate((v) => v.pause());
      await checkFit(page);
      await page.goto(url("v8/"));
      assert.equal(await page.innerText("h1"), "vmfork(8)");
      await page.click("#compare");
      assert.equal(await page.innerText("#vm"), "VM 5");
      assert.equal(
        await page.locator("#inspect").evaluate((a) => a.href),
        new URL("replay/#forks-5", base).href,
      );
      await checkFit(page);
      if (remote) {
        await page.click("#inspect");
        await page.waitForURL(new URL("replay/#forks-5", base).href);
        assert.match(await page.innerText("#py-title"), /VM 5.*Rejected/);
      }
      assert.deepEqual(errors, []);
      console.log(
        "PASS",
        width,
        "home, replay, 12 cuts, video playback + seek, v8",
        media,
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
