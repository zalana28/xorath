import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const errors = [];
try {
  const p = await b.newPage({ viewport: { width: 1420, height: 960 } });
  p.setDefaultTimeout(15000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("422"))
      errors.push(m.text());
  });
  const button = (name) => p.getByRole("button", { name, exact: true }).first();
  const click = async (name) => button(name).click();
  const fits = async () =>
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "Page overflows",
    );
  await p.goto("http://127.0.0.1:" + (process.env.PORT || 4317));
  await button("View Virtax run").waitFor();
  await click("How it works");
  await click("Close");
  await click("Custom");
  const fields = p.getByRole("spinbutton");
  await fields.nth(0).fill("731042");
  await fields.nth(1).fill("0");
  await click("Start investigation");
  await p.locator("main [role=alert]").waitFor();
  await fields.nth(1).fill("37");
  await click("Start investigation");
  await button("Cancel run").waitFor();
  await button("New investigation").waitFor();
  assert.equal(await p.locator(".answer").innerText(), "731,042");
  await click("Show full trace");
  assert.equal(await p.locator(".trace .row:not(.head)").count(), 19);
  await p.locator("summary").first().click();
  await fits();
  const download = p.waitForEvent("download");
  await click("Export evidence");
  const file = await (await download).path();
  execFileSync(
    process.execPath,
    ["--import", "tsx", "scripts/verify.ts", file],
    { stdio: "inherit" },
  );
  await click("New investigation");
  await click("Random");
  await click("Start investigation");
  await click("Cancel run");
  await p.getByText("Cancelled by operator").waitFor();
  await click("Benchmarks");
  const workers = (
    await (await p.request.get(new URL("/api/status", p.url()).href)).json()
  ).workers;
  assert.equal(workers.length, 3);
  for (const [i, name] of ["Worker A", "Worker B", "Original"].entries()) {
    await click(name);
    assert.equal(await button(name).getAttribute("aria-pressed"), "true");
    assert.deepEqual(
      await p.locator(".batch-item code").allTextContents(),
      ["separate", "concurrent", "pooled"].map(
        (k) => (workers[i][k] / 1000).toFixed(2) + " s",
      ),
    );
  }
  const more = p.locator(".throughput summary");
  await more.focus();
  await p.keyboard.press("Enter");
  await p.locator(".throughput table").waitFor();
  assert.equal(await p.locator(".throughput tbody tr").count(), 2);
  assert.equal(await p.locator(".batch-item").count(), 3);
  await p.emulateMedia({ reducedMotion: "reduce" });
  for (const [width, height] of [
    [375, 812],
    [812, 375],
    [1420, 960],
  ]) {
    await p.setViewportSize({ width, height });
    await fits();
    assert(
      await p
        .locator(".throughput")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    );
  }
  await more.click();
  await p.emulateMedia({ reducedMotion: "no-preference" });
  await click("Run benchmark");
  await button("New benchmark").waitFor();
  assert.equal(await p.locator(".trace .row:not(.head)").count(), 10);
  await p.getByRole("heading", { name: "Full trial time" }).waitFor();
  await click("Run history");
  await p.locator(".history").last().click();
  await button("New investigation").waitFor();
  assert.equal(await p.locator(".answer").innerText(), "731,042");
  await click("New investigation");
  await click("View Virtax run");
  await p
    .getByText("4 of 4 P50 restores confirmed", { exact: false })
    .waitFor();
  assert.equal(await p.locator(".branch[data-phase=confirmed]").count(), 4);
  await p.locator(".branch").nth(3).click();
  await p.getByRole("heading", { name: "R · Clean replay" }).waitFor();
  await click("Close");
  await click("Replay trace");
  await button("Pause").waitFor();
  await click("Pause");
  await p.getByLabel("Trace position").press("End");
  assert.equal(await p.getByLabel("Trace position").inputValue(), "19");
  await click("Inspect log ↓");
  await p.locator(".log[open]").waitFor();
  assert.equal(
    await p.locator(".log div").filter({ hasText: "Fork ready" }).count(),
    5,
  );
  await p.setViewportSize({ width: 390, height: 844 });
  await fits();
  const saved = p.getByLabel("Archived experiment");
  const cases = await saved
    .locator("option")
    .evaluateAll((items) => items.map((o) => o.value));
  for (const key of cases) {
    await saved.selectOption(key);
    await p.waitForFunction(
      (k) =>
        document.querySelector('[aria-label="Archived experiment"]')?.value ===
        k,
      key,
    );
    await button("New investigation").waitFor();
    const data = (
      await (
        await p.request.get(
          "http://127.0.0.1:" +
            (process.env.PORT || 4317) +
            "/api/archive/" +
            key,
        )
      ).json()
    ).evidence.record.result;
    assert.equal(
      await p.locator(".answer").innerText(),
      data.answers.index.toLocaleString("en-US"),
    );
    await fits();
  }
  console.log("Verified saved challenge selections", cases);
  await click("New investigation");
  await fits();
  await click("Random");
  await click("Start investigation");
  await button("New investigation").waitFor();
  await fits();
  await click("Benchmarks");
  await fits();
  if (fs.existsSync("evidence/virtax-benchmark.json")) {
    await click("View Virtax run");
    await button("New benchmark").waitFor();
    await fits();
  }
  const picker = p.getByLabel("Archived experiment");
  const options = await picker
    .locator("option")
    .evaluateAll((items) => items.map((o) => o.value));
  for (const key of options) {
    await picker.selectOption(key);
    await p.waitForFunction(
      (k) =>
        document.querySelector('[aria-label="Archived experiment"]')?.value ===
        k,
      key,
    );
    await button("New benchmark").waitFor();
    assert.equal(
      await p.locator(".trace .row:not(.head)").count(),
      key.includes("verified") ? 10 : 5,
    );
    await fits();
  }
  console.log("Verified saved benchmark selections", options);
  assert.deepEqual(errors, []);
  console.log(
    "PASS desktop, phone, validation, challenge, 19 probes, export, cancellation, benchmark, history, archive",
  );
} finally {
  await b.close();
}
