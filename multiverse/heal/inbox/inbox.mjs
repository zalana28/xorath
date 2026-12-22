import { createServer } from "node:http";
import {
  appendFileSync,
  readFileSync,
  writeFileSync,
  renameSync,
} from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const rebuild = process.argv[2] === "journal";
const sum = (data) =>
  createHash("sha256").update(JSON.stringify(data)).digest("hex");
const valid = (e) =>
  typeof e.id === "string" &&
  /^[a-z0-9-]{1,32}$/.test(e.id) &&
  typeof e.value === "string";
function journal() {
  const raw = readFileSync("events.log", "utf8"),
    events = [];
  if (!raw) return events;
  assert(raw.endsWith("\n"));
  const ids = new Set();
  for (const line of raw.trimEnd().split("\n")) {
    const { event, digest } = JSON.parse(line);
    assert(valid(event) && digest === sum(event) && !ids.has(event.id));
    ids.add(event.id);
    events.push(event);
  }
  return events;
}
function restore() {
  const events = journal();
  if (!rebuild)
    assert.deepEqual(JSON.parse(readFileSync("index.json")), events);
  return events;
}
function persist(events) {
  const path = "index." + process.pid;
  writeFileSync(path, JSON.stringify(events), { flush: true });
  renameSync(path, "index.json");
}
const app = createServer(async (req, res) => {
  const send = (status, data) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(data));
  };
  try {
    if (req.method === "POST" && req.url === "/events") {
      let body = "";
      req.setEncoding("utf8");
      for await (const part of req) {
        body += part;
        if (body.length > 4096) return send(413, { error: "size" });
      }
      let event;
      try {
        event = JSON.parse(body);
      } catch {
        return send(400, { error: "json" });
      }
      if (!valid(event)) return send(400, { error: "event" });
      const events = restore(),
        prior = events.find((e) => e.id === event.id);
      if (prior)
        return send(prior.value === event.value ? 200 : 409, {
          duplicate: true,
        });
      appendFileSync(
        "events.log",
        JSON.stringify({ event, digest: sum(event) }) + "\n",
        { flush: true },
      );
      persist([...events, event]);
      return send(201, { id: event.id });
    }
    if (req.method === "GET" && req.url === "/events")
      return send(200, restore());
    if (req.method === "GET" && req.url === "/events/a")
      return send(200, restore().find((e) => e.id === "a") ?? null);
    send(404, { error: "missing" });
  } catch {
    send(503, { error: "store unavailable" });
  }
});
app.listen(+process.env.PORT, "127.0.0.1");
