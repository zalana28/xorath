const assert = require("node:assert/strict");
const { chromium, webkit } = require("playwright");
const { serve } = require("./replay-host.cjs");
const fs = require("node:fs");
const path = require("node:path");
const read = (n, f) =>
  JSON.parse(
    fs.readFileSync(path.resolve("checkout/evidence/qprod" + n, f + ".json")),
  );
const target = process.argv[2] || "_site",
  remote = target.startsWith("https://");
const chapters = [25.25, 33.85, 47.65, 56, 64.85, 69.15];

async function test(engine, base) {
  const browser = await engine.launch({
    executablePath: engine === webkit ? process.env.XR_WEBKIT : undefined,
  });
  try {
    for (const width of [1366, 390]) {
      const p = await browser.newPage({
        viewport: { width, height: 900 },
        reducedMotion: width === 390 ? "reduce" : "no-preference",
      });
      p.setDefaultTimeout(remote ? 45000 : 12000);
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      p.on("response", (r) => {
        if (r.status() >= 400) errors.push(r.status() + " " + r.url());
      });
      p.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      const fits = async () => {
        await p.evaluate(() => document.fonts.ready);
        assert(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          "horizontal overflow",
        );
      };
      const healthy = async (num) =>
        p.waitForFunction(
          (n) =>
            document.querySelector("#health").textContent ===
            "Epoch " + (2 + n),
          num,
        );
      await p.goto(base.href);
      await fits();
      assert.equal(await p.innerText("#orders"), "0");
      await p.click("#play");
      await p.click("#reset");
      await healthy(0);
      await p.focus("#kill");
      await p.keyboard.press("Enter");
      await healthy(1);
      for (let n = 1; n <= 5; n++) {
        if (n !== 1) {
          await p.click("#kill");
          await healthy(n);
        }
        assert.equal(await p.innerText("#counter"), n + " / 5 crashes");
        assert.equal(await p.innerText("#orders"), n === 5 ? "1" : "0");
        assert.equal(await p.innerText("#units"), n === 5 ? "0" : "1");
        await p.click("#raw");
        const log = JSON.parse(await p.innerText("#json"));
        assert.equal(log.signal.signal, "SIGKILL");
        assert.equal(log.takeover.epoch, log.signal.epoch + 1);
        assert.equal(log.signal.rev, ["23", "25", "28", "30", "32"][n - 1]);
        await p.keyboard.press("Escape");
        await p.waitForSelector("dialog", { state: "hidden" });
        await fits();
      }
      await p.click("#kill");
      for (const [op, code] of [
        ["retry", 200],
        ["first", 201],
        ["conflict", 409],
        ["rival", 409],
      ]) {
        await p.click('[data-op="' + op + '"]');
        assert.match(await p.innerText("#answer"), new RegExp("HTTP " + code));
        assert.equal(await p.innerText("#orders"), "1");
      }
      await p.click('nav a[href="#lab"]');
      await p.waitForSelector("#labTitle");
      for (let i = 1; i <= 8; i++) {
        await p
          .locator("#cases button")
          .nth(i - 1)
          .click();
        const plan = read(i, "plan"),
          state = read(i, "final").state;
        const expected = plan.order
          .map((m, j) => [m, state.results[j].buyer.cents])
          .sort((a, b) => a[0] - b[0]);
        assert.deepEqual(
          await p
            .locator("#branches button")
            .evaluateAll((all) => all.map((b) => b.firstChild.textContent)),
          expected.map(([, c]) => "$" + (c / 100).toFixed(2)),
        );
        await p.click("#reveal");
        assert.equal(
          await p.locator("#branches .match").count(),
          read(i, "choice").ok.filter(Boolean).length,
        );
        const decision = await p.innerText("#decision");
        assert.match(
          decision,
          {
            sold: /one order/,
            ambiguous: /Two branches/,
            drift: /stale/,
            impossible: /No price/,
          }[state.reason],
        );
        await fits();
      }
      await p.locator("#cases button").nth(1).click();
      await p.locator("#toggles button").first().click();
      await p.locator("#toggles button").nth(2).click();
      assert.equal(await p.innerText("#price"), "$76.06");
      await p.click("#probe");
      assert.match(await p.getAttribute("#file", "href"), /qprod2\/retry.txt/);
      await p.click("#close");
      await p.click('a[href="#evidence"]');
      await p.waitForSelector("#chart");
      await fits();
      assert.match(await p.innerText("#speed"), /5.15×/);
      await p.click('[data-n="20000"]');
      assert.match(await p.innerText("#speed"), /3.21×/);
      await p.click('a[href="#replay/5"]');
      await healthy(5);
      const watch = new URL("checkout/watch/", base);
      if (remote) await p.click(".watch");
      else await p.goto(watch.href);
      await p.waitForSelector("video");
      await fits();
      await p.waitForFunction(
        () => document.querySelector("video").readyState >= 1,
      );
      if ((await p.getAttribute("#cc", "aria-pressed")) === "true")
        await p.click("#cc");
      await p.click("#cc");
      await p.waitForFunction(
        () => document.querySelector("track").track.cues?.length === 20,
      );
      const v = p.locator("video");
      const media = await v.evaluate((v) => [
        v.videoWidth,
        v.videoHeight,
        v.duration,
        v.currentSrc,
      ]);
      assert.deepEqual(media.slice(0, 2), [1920, 1080]);
      assert(Math.abs(media[2] - 80) < 0.2);
      for (const t of chapters) {
        await p.click('[data-time="' + t + '"]');
        await p.waitForFunction((t) => {
          const v = document.querySelector("video");
          return (
            !v.paused &&
            !v.seeking &&
            v.currentTime > t + 0.1 &&
            v.currentTime < t + 5
          );
        }, t);
      }
      await v.evaluate((v) => v.pause());
      await p.click("summary");
      assert.match(await p.innerText("details"), /Crash five/);
      await p.click("nav a");
      await p.waitForSelector("#kill");
      await p.goto(watch.href + "#crash-5");
      await p.waitForFunction(
        () =>
          Math.abs(document.querySelector("video").currentTime - 64.85) < 0.2,
      );
      await p.goto(new URL("postgres/", base).href);
      assert.equal(await p.innerText("#charge"), "$76.05");
      if (remote) {
        await p.goto(base.href + "#prices");
        await p.waitForURL(new URL("postgres/#prices", base).href);
        assert.equal(await p.innerText("#charge"), "$76.05");
      }
      assert.deepEqual(errors, []);
      console.log(
        "PASS",
        engine.name(),
        width,
        media[3].split("/").pop(),
        "5 handoffs, 64 prices, 4 HTTP replies, captions, film chapters, v9.2 archive",
      );
      await p.close();
    }
  } finally {
    await browser.close();
  }
}
(async () => {
  const { base, server } = remote
    ? { base: new URL(target) }
    : await serve(target, true);
  try {
    await test(chromium, base);
    if (process.env.XR_WEBKIT) await test(webkit, base);
  } finally {
    server?.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
