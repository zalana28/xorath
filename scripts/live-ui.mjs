import { chromium } from "playwright";
import assert from "node:assert/strict";
import { verify } from "../src/evidence.ts";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
assert.equal(process.env.FORKLINE_LAB, "isolated");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
const errors = [];
try {
  const size = { width: 1500, height: 990 };
  const context = await browser.newContext({
    viewport: size,
    recordVideo: { size, dir: ".runtime/live/video" },
  });
  const page = await context.newPage();
  const video = page.video();
  const cue = (text) =>
    page.evaluate((t) => {
      document.getElementById("liveCaption").textContent = t;
    }, text);
  const wait = (n) => page.waitForTimeout(n);
  page.setDefaultTimeout(180000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  const btn = (name) => page.getByRole("button", { name, exact: true }).first();
  await page.goto("http://127.0.0.1:4317");
  await page.getByLabel("Runtime", { exact: true }).selectOption("virtax");
  await page.evaluate(() => {
    const el = document.createElement("aside");
    el.style =
      "display:flex;align-items:center;gap:32px;position:fixed;inset:auto 0 0 0;height:88px;background:#10252c;color:white;border-top:2px solid #65ebc8;padding:0 50px;font-size:23px;z-index:50";
    el.innerHTML =
      '<strong style="font:19px var(--mono);color:#65ebc8">VIRTAX  /  LIVE</strong><span id="liveCaption"></span>';
    document.body.append(el);
    document.body.style.paddingBottom = "150px";
  });
  await cue(
    "One million transactions. Four machines. Can we find one private change in 19 questions?",
  );
  await wait(3400);
  mkdirSync(".runtime/live", { recursive: true });
  for (const test of ["custom", "random"]) {
    if (test === "custom") {
      await btn("Custom").click();
      const fields = page.getByRole("spinbutton");
      await fields.nth(0).fill("731042");
      await fields.nth(1).fill("37");
    } else await btn("Random").click();
    await cue(
      test === "custom"
        ? "Add 37 cents at index 731,042. Only branch J receives the choice."
        : "A fresh run with a random edit checks whether this works beyond the example.",
    );
    await wait(3000);
    await btn("Start investigation").click();
    await cue(
      "The controller is creating a private machine on a single Virtax worker inside Boxd.",
    );
    const messages = [
      "The guest runs an approved C++ binary. A separate recorder confirms capture and restore.",
      "P0 keeps the original CSV. A fork processes 500,000 rows and stops at a second barrier.",
      "P50 preserves the aggregate and exact input offset in the running process.",
      "H keeps the hash table. D converts it to arrays. J edits one amount. R replays the clean input.",
      "The investigator gets a difference and can ask only whether two prefix totals match.",
    ];
    const timer = setInterval(() => {
      if (messages.length) void cue(messages.shift());
    }, 6500);
    await btn("Cancel run").waitFor();
    await Promise.race([
      btn("New investigation").waitFor(),
      page
        .locator("main [role=alert]")
        .waitFor()
        .then(async () => {
          throw Error(await page.locator("main [role=alert]").innerText());
        }),
    ]);
    clearInterval(timer);
    await cue(
      "The answer is locked before the private choice is revealed. A fresh replay matches the reference.",
    );
    await wait(4200);
    const download = page.waitForEvent("download");
    await btn("Export evidence").click();
    const data = JSON.parse(
      readFileSync(await (await download).path(), "utf8"),
    );
    verify(data);
    const x = data.record;
    assert.equal(x.platform, "virtax");
    if (test === "custom") assert.equal(x.result.answers.index, 731042);
    assert.equal(
      x.events.filter((e) => e.partial === x.result.checkpoint.checksum).length,
      4,
    );
    assert.equal(await page.locator(".family .row:not(.head)").count(), 4);
    await page.locator(".trace summary").first().click();
    await page
      .locator(".family")
      .evaluate((e) =>
        e.scrollIntoView({ block: "center", behavior: "smooth" }),
      );
    await cue(
      "Four independent machines and boot disks share a single origin, memory marker and byte offset.",
    );
    await wait(4900);
    await page
      .locator(".family")
      .screenshot({ path: ".runtime/live/" + test + ".png" });
    writeFileSync(
      ".runtime/live/" + test + ".json",
      JSON.stringify(data, null, 2) + "\n",
    );
    console.log(
      JSON.stringify({
        test,
        id: x.id,
        platform: x.platform,
        steps: x.result.answers.steps.length,
        index: x.result.answers.index,
        delta: x.result.answers.delta,
      }),
    );
    await page.evaluate(() => scrollTo({ top: 0, behavior: "smooth" }));
    await wait(800);
    await btn("New investigation").click();
  }
  await cue(
    "Each JSON export includes the full trace, Point IDs, checksums and the final inventory check.",
  );
  await wait(3300);
  await context.close();
  await video.saveAs(".runtime/live/demo.webm");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
