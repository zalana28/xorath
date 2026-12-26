// Exercise the staged site or the actual public Pages URL as an anonymous visitor.
const { chromium, webkit } = require("playwright");
const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const { readFileSync } = require("node:fs");
const { once } = require("node:events");
const { resolve } = require("node:path");

const target = process.argv[2] || "_site";
const remote = target.startsWith("https://");
let server;

async function root() {
  if (remote) return new URL(target);
  // The browser can seek only when the static host supports byte ranges.
  const files = new Map([
    ["/", ["index.html", "text/html"]],
    ["/font.css", ["font.css", "text/css"]],
    ["/postgres/watch/", ["postgres/watch/index.html", "text/html"]],
    ["/postgres/en.vtt", ["postgres/en.vtt", "text/vtt"]],
    ["/postgres/poster.jpg", ["postgres/poster.jpg", "image/jpeg"]],
    ["/postgres/demo.mp4", ["postgres/demo.mp4", "video/mp4"]],
    ["/postgres/demo.webm", ["postgres/demo.webm", "video/webm"]],
  ].map(([path, [file, type]]) => [path, { type, data: readFileSync(resolve(target, file)) }]));
  server = createServer((req, res) => {
    const file = files.get(req.url);
    if (!file) return res.writeHead(req.url === "/favicon.ico" ? 204 : 404).end();
    const {type, data} = file;
    const size = data.length;
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
    const first = range ? Number(range[1]) : 0;
    const last = Math.min(Number(range?.[2] || size - 1), size - 1);
    if (first > last) return res.writeHead(416, {"Content-Range": "bytes */" + size}).end();
    if (range) res.setHeader("Content-Range", "bytes " + first + "-" + last + "/" + size);
    res.writeHead(range ? 206 : 200, {
      "Content-Type": type, "Accept-Ranges": "bytes", "Content-Length": last - first + 1,
    }).end(data.subarray(first, last + 1));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return new URL("http://127.0.0.1:" + server.address().port + "/");
}

async function visit(engine, base) {
  const browser = await engine.launch({
    executablePath: engine === webkit ? process.env.XR_WEBKIT : undefined,
  });
  try {
    for (const width of [1366, 390]) {
      const page = await browser.newPage({
        viewport: { width, height: 900 },
        reducedMotion: width < 500 ? "reduce" : "no-preference",
      });
      page.setDefaultTimeout(remote ? 45000 : 15000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("response", (r) => {
        if (r.status() >= 400) errors.push(r.status() + " " + r.url());
      });
      const fits = async () => {
        await page.evaluate(() => document.fonts.ready);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      };
      await page.goto(base.href);
      await fits();
      assert.equal(await page.innerText("#charge"), "$76.05");
      if (width > 730) {
        // Stale reveal animation must never overwrite the next case.
        await page.click("#reveal");
        await page.locator("#situations button").nth(3).click();
        await page.waitForTimeout(680);
        assert.equal(await page.innerText("#pick"), "");
        await page.locator("#situations button").first().click();
      }
      for (const [i, text] of ["Cancel B", "Cancel A", "Keep both", "Abstain"].entries()) {
        await page.locator("#situations button").nth(i).click();
        await page.click("#reveal");
        await page.waitForFunction(t => document.getElementById("pick").textContent.startsWith(t), text);
        assert.equal(await page.innerText("#admit"), i === 3 ? "Rejected" : "Accepted");
        if (i !== 3) assert.equal(await page.innerText("#charge"), "$76.06");
        await fits();
      }
      await page.click(".ticket summary");
      const record = JSON.parse(await page.innerText("#observed"));
      assert.equal(record.point, record.vm.point);
      assert.match(await page.getAttribute("#record", "href"), /qp4\/arm4\.json$/);
      await page.click('nav a[href="#migration"]');
      await page.click("#solve");
      assert.equal(await page.innerText("#label"), "Accepted");
      await page.click('nav a[href="#compare"]');
      assert.match(await page.innerText("#charts"), /21\.191 s/);
      const watch = "postgres/watch/";
      assert.equal(await page.getAttribute(".watch", "href"), "https://zalana28.github.io/xorath/" + watch);
      if (remote) await page.click(".watch");
      else await page.goto(new URL(watch, base).href);
      await page.waitForURL(new URL(watch, base).href);
      await fits();
      await page.waitForFunction(() => document.querySelector("video").readyState >= 1);
      if (await page.getAttribute("#cc", "aria-pressed") === "true") await page.click("#cc");
      assert.equal(await page.getAttribute("#cc", "aria-pressed"), "false");
      await page.click("#cc");
      assert.equal(await page.getAttribute("#cc", "aria-pressed"), "true");
      await page.waitForFunction(() => {
        const v = document.querySelector("video");
        return v.readyState >= 1 && v.textTracks[0]?.cues?.length > 0;
      });
      const media = await page.locator("video").evaluate(v => ({
        width: v.videoWidth, height: v.videoHeight, duration: v.duration,
        captions: v.textTracks[0].cues.length, url: new URL(v.currentSrc).pathname,
      }));
      assert.equal(media.width, 1920);
      assert.equal(media.height, 1080);
      assert(Math.abs(media.duration - 90) < 0.2);
      assert.equal(media.captions, 32);
      for (const t of [36, 66]) {
        await page.click('[data-time="' + t + '"]');
        await page.waitForFunction(x => {
          const v = document.querySelector("video");
          return !v.paused && !v.seeking && v.currentTime > x + 0.18 && v.currentTime < x + 5;
        }, t);
      }
      await page.locator("video").evaluate(v => v.pause());
      await page.click("details summary");
      assert.match(await page.innerText("details"), /Check the receipts yourself/);
      await fits();
      await page.click("nav a");
      await page.waitForURL(base.href);
      assert.equal(await page.innerText("#charge"), "$76.05");
      assert.deepEqual(errors, []);
      console.log("PASS", engine.name(), width, media.url, "4 cases, evidence, migration, chapters, captions, return");
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

(async () => {
  const base = await root();
  await visit(chromium, base);
  if (process.env.XR_WEBKIT) await visit(webkit, base);
})().catch(e => { console.error(e); process.exitCode = 1; })
  .finally(() => { if (server) server.close(); });
