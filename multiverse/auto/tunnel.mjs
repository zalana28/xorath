// HTTP only. Both halves are joined via authenticated SSH stdio.
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
const [role, rawPort] = process.argv.slice(2);
const port = Number(rawPort);
const lines = createInterface({ input: process.stdin });
const send = (x) => process.stdout.write(JSON.stringify(x) + "\n");
if (role === "backend") {
  lines.on("line", async (line) => {
    const { id, path, method, body } = JSON.parse(line);
    try {
      if (!["/health", "/append", "/read"].includes(path)) throw Error();
      const r = await fetch("http://127.0.0.1:" + port + path, {
        method,
        body: body || undefined,
        signal: AbortSignal.timeout(3000),
      });
      send({ id, status: r.status, data: await r.text() });
    } catch {
      send({ id, status: 503, data: "{}" });
    }
  });
} else if (role === "front") {
  const pending = new Map();
  const server = createServer(async (req, res) => {
    let body = "";
    req.setEncoding("utf8");
    for await (const part of req) {
      body += part;
      if (body.length > 65536) return res.writeHead(413).end();
    }
    const id = randomUUID();
    const timeout = setTimeout(() => {
      pending.delete(id);
      res.writeHead(504).end();
    }, 4000);
    pending.set(id, ({ status, data }) => {
      clearTimeout(timeout);
      res.writeHead(status, { "content-type": "application/json" }).end(data);
    });
    send({ id, path: req.url, method: req.method, body });
  });
  lines.on("line", (line) => {
    const reply = JSON.parse(line);
    pending.get(reply.id)?.(reply);
    pending.delete(reply.id);
  });
  server.listen(port, "127.0.0.1");
  lines.on("close", () => {
    server.close();
    server.closeAllConnections();
  });
} else throw Error("Expected front or backend");
