// Opt-in only. Runs one real synthetic incident on a preconfigured private cluster.
const { chromium } = require("playwright");
const { fork } = require("node:child_process");
const { once } = require("node:events");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
(async () => {
  assert.equal(process.env.FORKLINE_LAB, "isolated");
  const origin = "http://127.0.0.1:18707";
  const browser = await chromium.launch();
  const child = fork("./console.mjs", ["evidence/a/model"], { silent: true });
  child.stderr.pipe(process.stderr);
  try {
    await Promise.race([
      once(child.stdout, "data"),
      once(child, "exit").then(() => {
        throw Error("Console failed");
      }),
    ]);
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      recordVideo: { dir: "runs/video", size: { width: 1440, height: 900 } },
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(origin);
    assert.equal(
      (await fetch(origin + "/run", { method: "POST" })).status,
      403,
    );
    await page.locator("#pick").selectOption("5");
    await page.locator("#crash").check();
    await wait(2200);
    await page.locator("button").click();
    await page.getByText(/Running ·/).waitFor();
    assert(await page.locator("button").isDisabled());
    await page.locator("#samples div").first().waitFor({ timeout: 190000 });
    await page.locator("a").waitFor({ timeout: 180000 });
    assert.equal(await page.locator("#samples div").count(), 8);
    await wait(1800);
    await page.locator("a").click();
    assert.equal(await page.locator(".lane").count(), 7);
    assert.match(
      await page.locator("#events").innerText(),
      /Controller killed and resumed/,
    );
    await wait(2100);
    await page.locator(".lane").nth(1).click();
    await page.evaluate(() => window.scrollTo(0, 300));
    await wait(2000);
    await page.locator(".lane").nth(4).click();
    await page.locator("#patch summary").click();
    await page.evaluate(() => window.scrollTo(0, 680));
    await wait(2800);
    await page.locator("#patch summary").click();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await wait(1800);
    await page.locator("#next").click();
    await wait(1900);
    await page.evaluate(() => window.scrollTo(0, 0));
    await wait(1400);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(
      "PASS live browser, eight restores, controller crash, inspection",
    );
  } finally {
    if (child.exitCode === null && child.signalCode === null)
      child.kill("SIGTERM");
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
