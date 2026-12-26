const { chromium, webkit } = require("playwright");
const assert = require("node:assert/strict");
const { serve } = require("./replay-host.cjs");
const target = process.argv[2] || "_site";
const online = target.startsWith("https://");

async function check(engine, base) {
  const browser = await engine.launch({
    executablePath: engine === webkit ? process.env.XR_WEBKIT : undefined,
  });
  try {
    for (const width of [1366, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 890 } });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("response", (r) => {
        if (r.status() >= 400) errors.push(r.status() + " " + r.url());
      });
      page.setDefaultTimeout(online ? 45000 : 15000);
      const watch = new URL("continuum/watch/", base);
      await page.goto(base.href);
      const link = page.locator('a[href="./continuum/watch/"]');
      assert.equal(await link.evaluate((a) => a.href), watch.href);
      await link.click();
      await page.waitForURL(watch.href);
      const v = page.locator("video");
      await page.waitForFunction(() => document.querySelector("video").readyState >= 1);
      const [w, h, seconds, src] = await v.evaluate((v) => [
        v.videoWidth, v.videoHeight, v.duration, v.currentSrc.split("/").pop(),
      ]);
      assert.deepEqual([w, h], [1920, 1080]);
      assert(Math.abs(seconds - 100) < 0.15);
      assert.match(await page.title(), /v10/);
      const cc = page.locator("#cc");
      if (await cc.getAttribute("aria-pressed") !== "true") await cc.click();
      await page.waitForFunction(() =>
        document.querySelector("track").track.cues?.length === 15);
      await cc.click();
      assert.equal(await cc.getAttribute("aria-pressed"), "false");
      await cc.click();
      assert.equal(await cc.getAttribute("aria-pressed"), "true");
      const jump = page.locator("[data-time]");
      const times = [0, 27, 36, 40, 48, 67, 76.15, 89.6];
      assert.equal(await jump.count(), times.length);
      for (const [i, t] of times.entries()) {
        await jump.nth(i).click();
        await page.waitForFunction((start) => {
          const v = document.querySelector("video");
          return !v.paused && !v.seeking && v.currentTime > start + 0.12 &&
            v.currentTime < start + 5;
        }, t);
        await v.evaluate((v) => v.pause());
      }
      await page.locator("summary").click();
      assert.match(await page.innerText("details"), /26.029/);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.goto(watch.href + "#loss");
      await page.waitForFunction(() =>
        Math.abs(document.querySelector("video").currentTime - 36) < 0.2);
      await page.reload();
      await page.waitForFunction(() =>
        Math.abs(document.querySelector("video").currentTime - 36) < 0.2);
      assert.deepEqual(errors, []);
      console.log("PASS", engine.name(), width, src, "1080p, 100s, 8 chapters, captions, transcript, host-loss link");
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
(async () => {
  const { base, server } = online ? { base: new URL(target) } : await serve(target, true, true);
  try {
    await check(chromium, base);
    if (process.env.XR_WEBKIT) await check(webkit, base);
  } finally {
    server?.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
