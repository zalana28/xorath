// Test staged files in CI and anonymous visits to the published site.
const assert = require("node:assert/strict");
const { chromium, webkit } = require("playwright");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const target = process.argv[2] || "_site",
  remote = target.startsWith("https://");
const url = (p) =>
  remote
    ? new URL(p, target).href
    : pathToFileURL(resolve(target, p, "index.html")).href;
(async () => {
  for (const engine of [chromium, ...(process.env.XR_WEBKIT ? [webkit] : [])]) {
    const browser = await engine.launch({
      executablePath:
        engine === webkit
          ? process.env.XR_WEBKIT
          : process.env.CHROMIUM_PATH || undefined,
    });
    try {
      for (const width of [1320, 768, 390, 320]) {
        const p = await browser.newPage({
          viewport: { width, height: 880 },
          reducedMotion: "reduce",
        });
        const errs = [];
        p.on("pageerror", (e) => errs.push(e.message));
        p.on("response", (r) => {
          if (r.status() >= 400) errs.push(r.status() + " " + r.url());
        });
        const fits = async () =>
          assert(
            await p.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth + 1,
            ),
            "overflow " + width + " " + p.url(),
          );
        const shot = async (id) => {
          if (
            process.env.XR_SHOTS &&
            engine === chromium &&
            [1320, 390].includes(width)
          )
            await p.screenshot({
              path: process.env.XR_SHOTS + "/" + id + width + ".png",
              fullPage: true,
            });
        };
        await p.goto(url("v9/"));
        assert.equal(
          await p.locator("#rescue-link").getAttribute("href"),
          "recovery/",
        );
        if (remote) {
          await p.click("#rescue-link");
          await p.waitForURL(url("v9/recovery/"));
        } else await p.goto(url("v9/recovery/"));
        await p.evaluate(() => document.fonts.ready);
        await fits();
        await shot("opening");
        assert.match(await p.innerText("#score"), /20 \/ 20/);
        assert.equal(await p.locator("#trial option").count(), 20);
        await p.locator("#fire").press("Enter");
        assert.match(await p.innerText("#receipt"), /VM 1 took the same port/);
        await shot("replacement");
        for (const target of ["broker", "etcd", "controller", "winner"]) {
          await p.click('[data-target="' + target + '"]');
          assert.equal(
            await p
              .locator('[data-target="' + target + '"]')
              .getAttribute("aria-pressed"),
            "true",
          );
          await fits();
        }
        await p.click("#evidence summary");
        for (let i = 0; i < 20; i++) {
          await p.selectOption("#trial", String(i));
          const report = JSON.parse(
            await p.locator("#data").textContent(),
          ).trial;
          assert.equal(report.report.name, "winter-" + i);
          assert.equal(report.report.winner, report.vm[report.choice].vm);
          assert.deepEqual(report.proof.slice(-2), [200, 409]);
          assert.equal(report.rows, 67);
          assert(
            (await p.getAttribute("#raw", "href")).endsWith("/winter-" + i),
          );
          await fits();
          if (width === 1320) {
            for (const b of report.vm) {
              await p.locator("#machines button").nth(b.index).click();
              assert.deepEqual(
                JSON.parse(await p.locator("#data").textContent()).selected,
                b,
              );
            }
          }
        }
        await p.click("#reset");
        assert.equal(await p.locator("#trial").inputValue(), "0");
        await p.click("#race");
        for (const id of ["cold", "warm"])
          assert.equal(
            await p.locator("#" + id).evaluate((e) => e.value),
            1000,
          );
        if (remote) await p.click(".primary");
        else await p.goto(url("v9/recovery/watch/"));
        await p.waitForURL(url("v9/recovery/watch/"));
        await fits();
        const video = p.locator("video");
        await video.evaluate((v) => {
          v.muted = true;
          return v.play();
        });
        await p.waitForFunction(
          () => document.querySelector("video").currentTime > 0.2,
        );
        const meta = await video.evaluate((v) => [
          v.videoWidth,
          v.videoHeight,
          v.duration,
        ]);
        assert.deepEqual(meta.slice(0, 2), [1920, 1080]);
        assert(Math.abs(meta[2] - 90) < 0.12);
        if (remote) {
          await video.evaluate((v) => {
            v.textTracks[0].mode = "hidden";
          });
          await p.waitForFunction(
            () =>
              document.querySelector("video").textTracks[0]?.cues?.length >= 20,
          );
        }
        await video.evaluate((v) => {
          v.currentTime = 40;
        });
        await p.waitForFunction(() => {
          const v = document.querySelector("video");
          return !v.seeking && v.currentTime > 40.4;
        });
        await video.evaluate((v) => v.pause());
        await shot("player");
        assert.deepEqual(errs, []);
        console.log(
          "PASS",
          engine.name(),
          width,
          "20 trials, failure selection, receipt, reset, CSV and 90s playback",
        );
        await p.close();
      }
    } finally {
      await browser.close();
    }
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
