// Independent HTTP front end. Run on the outer host with only storage.mjs.
// The journal survives controller exits. Backend routing stays inside Virtax.
import { createServer } from "node:http";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { journal } from "./storage.mjs";
export async function listen(file, port, auth, upstream, admin) {
  assert(auth.length >= 32);
  const j = journal(file);
  let active;
  async function backend(t, path, rows) {
    const r = await fetch("http://127.0.0.1:" + upstream + path, {
      method: rows ? "POST" : "GET",
      body: rows ? JSON.stringify({ machine: t.machine, rows }) : undefined,
      headers: { authorization: "Bearer " + t.token, connection: "close" },
      signal: AbortSignal.timeout(8000),
    });
    const reply = await r.json();
    assert.equal(r.status, 200);
    assert.equal(reply.machine, t.machine);
    return reply;
  }
  const server = createServer(async (req, res) => {
    const send = (status, value) =>
      res
        .writeHead(status, {
          "content-type": "application/json",
          "cache-control": "no-store",
        })
        .end(JSON.stringify(value));
    try {
      const access = req.headers.authorization;
      async function decode() {
        let raw = "";
        for await (const chunk of req) {
          raw += chunk;
          assert(raw.length <= 512);
        }
        return JSON.parse(raw);
      }
      if (
        req.url === "/flush" &&
        req.method === "POST" &&
        admin &&
        access === "Bearer " + admin
      ) {
        const t = await decode();
        assert(
          Number.isSafeInteger(t.offset) &&
            Number.isSafeInteger(t.limit) &&
            t.offset >= 0 &&
            t.limit > t.offset,
        );
        const rows = j.rows().slice(t.offset, t.limit);
        assert.equal(rows.length, t.limit - t.offset);
        const ack = await backend(t, "/payments", rows);
        assert.equal(ack.inserted, rows.length);
        active = t;
        return send(200, ack);
      }
      if (access !== "Bearer " + auth) return send(403, {});
      if (req.method === "POST" && req.url === "/payments")
        return send(202, j.accept(await decode()));
      const match = req.url.match(/^\/payments\/(\d{1,8})$/);
      if (req.method === "GET" && match) {
        const id = +match[1],
          payload = j.get(id);
        if (!payload) return send(404, {});
        if (active && id <= 170000 + active.limit) {
          try {
            const read = await backend(active, req.url);
            assert.equal(read.mode, "active");
            assert.deepEqual(read.row.slice(0, 3), payload);
            return send(200, read);
          } catch {
            return send(202, { state: "pending", payload });
          }
        }
        return send(202, { state: "pending", payload });
      }
      send(404, {});
    } catch {
      send(409, {});
    }
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  return {
    rows: j.rows,
    port: server.address().port,
    close: async () => {
      await new Promise((r) => server.close(r));
      j.close();
    },
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [file, key, port, upstream] = process.argv.slice(2);
  const { user, admin } = JSON.parse(readFileSync(key));
  assert(user !== admin && admin.length >= 32);
  assert(
    [+port, +upstream].every(
      (v) => Number.isInteger(v) && v >= 1024 && v < 65536,
    ),
  );
  await listen(file, +port, user, +upstream, admin);
  console.log("Outer gateway listening on loopback", port);
}
