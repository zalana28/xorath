const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { resolve, join } = require("node:path");
const { pathToFileURL } = require("node:url");
const { existsSync, readFileSync, statSync } = require("node:fs");

const target = process.argv[2] || "_site";
const remote = /^https?:/.test(target);
const url = (path = "") => {
  if (remote) return new URL(path, target).href;
  const [name, hash] = path.split("#");
  return (
    pathToFileURL(resolve(target, name, "index.html")).href +
    (hash ? "#" + hash : "")
  );
};
const run = JSON.parse(
  readFileSync(join(__dirname, "../paradox/evidence/python/eight.json")),
);
const layout = async (p) =>
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "Page overflows at " + p.viewportSize().width,
  );
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  try {
    for (const width of [1440, 320, 390, 768, 1024]) {
      const p = await browser.newPage({
        viewport: { width, height: 920 },
        reducedMotion: "reduce",
      });
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      p.on("console", (msg) => {
        if (msg.type() === "error") errors.push(msg.text());
      });
      p.setDefaultTimeout(remote ? 20000 : 6500);
      await p.goto(url());
      await p.evaluate(() => document.fonts.ready);
      assert.equal(await p.textContent("h1"), "vmfork(8)");
      const options = p.locator(".branch");
      assert.equal(await options.count(), 8);
      assert.equal(await p.textContent("#vm"), "VM 4");
      for (const [i, branch] of run.branches.entries()) {
        await options.nth(i).press("Enter");
        assert.equal(await p.textContent("#vm"), "VM " + i);
        assert.equal(await p.locator(".branch[aria-pressed=true]").count(), 1);
        assert.equal(await options.nth(i).getAttribute("aria-pressed"), "true");
        const codes = await p.locator("tbody td:last-child").allTextContents();
        assert.deepEqual(
          codes.map((s) => parseInt(s, 10)),
          branch.reply.result.outcomes,
        );
        const end =
          branch.vm === run.after.machine
            ? "Port " + run.portAfter.port
            : "Rejected";
        assert.equal(
          await p.textContent("#result"),
          branch.reply.result.rows.length + " rows · " + end,
        );
        await layout(p);
      }
      await p.click("#compare");
      assert.equal(await p.textContent("#vm"), "VM 4");
      await p.click("#compare");
      assert.equal(await p.textContent("#vm"), "VM 5");
      assert.equal(await p.textContent("td.mismatch"), "200 ×");
      const link = await p.getAttribute("#inspect", "href");
      assert.equal(link, "replay/#forks-5");
      if (!remote) {
        for (const href of await p
          .locator("a")
          .evaluateAll((nodes) => nodes.map((a) => a.getAttribute("href")))) {
          if (!href.startsWith("https:") && !href.startsWith("#")) {
            const dest = resolve(target, href.split("#")[0]);
            assert(
              existsSync(dest) && statSync(join(dest, "index.html")).size > 0,
              href,
            );
          }
        }
      }
      if (remote) {
        await p.click("#inspect");
        await p.waitForURL(url(link));
      } else await p.goto(url(link));
      assert.match(await p.textContent("#py-title"), /VM 5.*Rejected/);
      await layout(p);
      await p.goto(url("replay/"));
      assert(await p.locator("#forks").isVisible());
      for (const tab of ["ghosts", "failures", "questions", "forks"]) {
        await p.goto(url("replay/#" + tab));
        await p.locator("#" + tab).waitFor({ state: "visible" });
        await layout(p);
      }
      await p.goto(url("paradox/"));
      await layout(p);
      const video = p.locator("video");
      await p.waitForFunction(
        () => document.querySelector("video").readyState >= 1,
      );
      const duration = await video.evaluate((v) => v.duration);
      assert(duration > 137 && duration < 138);
      if (width === 1440 || width === 390) {
        for (const i of [1, 2, 0]) {
          const button = p.locator("[data-start]").nth(i);
          await button.click();
          const t = Number(await button.getAttribute("data-start"));
          await p.waitForFunction((time) => {
            const v = document.querySelector("video");
            return (
              !v.paused &&
              !v.seeking &&
              v.currentTime > time &&
              v.currentTime < time + 6 &&
              v.videoWidth === 1440
            );
          }, t);
          await video.evaluate((v) => v.pause());
          assert.equal(await button.getAttribute("aria-current"), "step");
        }
      }
      assert.deepEqual(errors, []);
      console.log(
        "PASS",
        width,
        "vmfork choices, keyboard, ledger, replay links, film and layout",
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
