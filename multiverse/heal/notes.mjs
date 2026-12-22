import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
const db = new DatabaseSync("notes.db");
db.exec(
  "PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY, body TEXT NOT NULL)",
);
const mode = process.argv[2];
const server = createServer(async (req, res) => {
  const send = (status, data) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(data));
  };
  try {
    if (req.method === "GET" && req.url === "/health")
      return send(200, { ok: true });
    if (req.method === "POST" && req.url === "/notes") {
      let body = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 8192) return send(413, { error: "too long" });
      }
      const { text } = JSON.parse(body);
      if (typeof text !== "string" || !text.trim())
        return send(400, { error: "invalid text" });
      return send(201, {
        id: db.prepare("INSERT INTO notes(body) VALUES (?)").run(text)
          .lastInsertRowid,
      });
    }
    if (req.method === "GET" && /^\/notes\/\d+$/.test(req.url)) {
      const row = db
        .prepare("SELECT body FROM notes WHERE id=?")
        .get(Number(req.url.slice(7)));
      if (!row) return send(404, { error: "missing" });
      const text =
        mode === "legacy" ? Buffer.from(row.body).toString("latin1") : row.body;
      return send(200, { text });
    }
    if (req.method === "GET" && req.url === "/integrity") {
      if (mode === "partial")
        return send(503, { error: "missing storage adapter" });
      return send(200, {
        integrity: db.prepare("PRAGMA integrity_check").get().integrity_check,
      });
    }
    send(404, { error: "missing" });
  } catch {
    send(400, { error: "request failed" });
  }
});
server.listen(Number(process.env.PORT), "127.0.0.1");
process.on("SIGTERM", () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
});
