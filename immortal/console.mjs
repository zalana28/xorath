import { createServer } from "node:http";
import { readFileSync, mkdirSync } from "node:fs";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { profiles } from "./contract.mjs";
import { model, check, json } from "./audit.mjs";
import { pack } from "./export.mjs";
import assert from "node:assert/strict";
const dir = process.argv[2],
  port = Number(process.argv[3] || 18707);
assert(
  process.env.FORKLINE_LAB === "isolated" &&
    process.env.FORKLINE_ALLOW_VIRTAX === "yes" &&
    process.env.VIRTAX_API_KEY,
);
const strategies = model(dir);
const token = randomUUID(),
  origin = "http://127.0.0.1:" + port;
let state = { running: false, lines: [], samples: [] },
  report;
async function launch(seed, crash) {
  const out = "runs/console-" + randomUUID();
  const worker = fork("./live.mjs", [dir, out, "1", String(seed)], {
    silent: true,
    env: { ...process.env, IMMORTAL_CRASH: crash ? "yes" : "no" },
  });
  worker.stdout.on("data", (data) => {
    state.lines.push(data.toString().trim());
  });
  worker.stderr.pipe(process.stderr);
  worker.on("message", (data) => {
    if (data.trial) state.samples.push(data.trial);
    else state.origin = data;
  });
  const [exit] = await once(worker, "exit");
  assert.equal(exit, 0);
  const record = check(json(out + "/" + seed + ".json"), strategies);
  report = readFileSync("report.html", "utf8")
    .replace("/*FONTS*/", () => readFileSync("font.css", "utf8"))
    .replace("/*RECORDS*/ null", () =>
      JSON.stringify({
        runs: [pack({ ...record, lab: "live" }, dir)],
      }).replaceAll("<", "\\u003c"),
    );
  state.complete = true;
}
const server = createServer(async (req, res) => {
  const send = (code, body, type = "application/json") => {
    res.writeHead(code, {
      "content-type": type + "; charset=utf-8",
      "cache-control": "no-store",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      "content-security-policy":
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:; connect-src 'self'; img-src data:",
    });
    res.end(body);
  };
  try {
    assert(req.headers.host === origin.slice(7));
    if (req.method === "GET" && req.url === "/") {
      const html = readFileSync("control.html", "utf8")
        .replace("/*FONTS*/", () => readFileSync("font.css", "utf8"))
        .replace("/*CONFIG*/ null", () => JSON.stringify({ token, profiles }));
      return send(200, html, "text/html");
    }
    if (req.method === "GET" && req.url === "/result" && report)
      return send(200, report, "text/html");
    assert(req.headers.authorization === "Bearer " + token);
    if (req.method === "GET" && req.url === "/state")
      return send(200, JSON.stringify(state));
    assert(
      req.method === "POST" &&
        req.url === "/run" &&
        req.headers.origin === origin,
    );
    let text = "";
    for await (const chunk of req) {
      text += chunk;
      assert(text.length <= 256);
    }
    const { seed, crash } = JSON.parse(text);
    assert(
      Number.isInteger(seed) &&
        seed >= 1 &&
        seed <= profiles.length &&
        typeof crash === "boolean",
    );
    if (state.running) return send(409, "{}");
    report = undefined;
    state = { running: true, lines: [], samples: [], seed, crash };
    launch(seed, crash)
      .catch((e) => {
        console.error(e);
        state.failed = true;
      })
      .finally(() => {
        state.running = false;
      });
    send(202, "{}");
  } catch {
    send(403, "{}");
  }
});
mkdirSync("runs", { recursive: true, mode: 0o700 });
server.listen(port, "127.0.0.1", () =>
  console.log("Private lab console", origin),
);
