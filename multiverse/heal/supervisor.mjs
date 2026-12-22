import { createServer, request } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { createHash, randomUUID } from "node:crypto";
import assert from "node:assert/strict";

const host = "127.0.0.1";
export const digest = (x) =>
  createHash("sha256")
    .update(typeof x === "string" ? x : JSON.stringify(x))
    .digest("hex");
export function validate(m) {
  assert(
    Array.isArray(m.commands) &&
      m.commands.length > 0 &&
      m.commands.length <= 10,
  );
  for (const entry of m.commands) {
    assert(/^[a-zA-Z][\w-]{0,40}$/.test(entry.name));
    assert(
      Array.isArray(entry.argv) &&
        entry.argv.length &&
        entry.argv.every((a) => typeof a === "string"),
    );
  }
  assert.equal(new Set(m.commands.map((x) => x.name)).size, m.commands.length);
  assert(Array.isArray(m.checks) && m.checks.length > 0);
  for (const c of [...m.checks, ...(m.after ?? [])]) {
    assert(/^\/(?!\/)/.test(c.path) && !/[\\\r\n]/.test(c.path));
    assert(Number.isInteger(c.status) && c.status >= 200 && c.status < 600);
    assert(Object.hasOwn(c, "json") || typeof c.text === "string");
  }
  for (const [key, min, max] of [
    ["port", 0, 65535],
    ["interval", 100, 60000],
    ["timeout", 100, 10000],
    ["attempts", 1, 20],
    ["startup", 500, 30000],
  ]) {
    if (m[key] != null)
      assert(Number.isInteger(m[key]) && m[key] >= min && m[key] <= max, key);
  }
  return m;
}
export async function probe(port, checks, timeout = 1200, token) {
  for (const [index, c] of checks.entries()) {
    try {
      const r = await fetch("http://" + host + ":" + port + c.path, {
        signal: AbortSignal.timeout(timeout),
        redirect: "manual",
        headers: {
          connection: "close",
          ...(token ? { "x-xorath-probe": token } : {}),
        },
      });
      let size = 0,
        parts = [];
      for await (const chunk of r.body ?? []) {
        size += chunk.length;
        if (size > 65536) throw Error("Oversize");
        parts.push(chunk);
      }
      const raw = Buffer.concat(parts).toString();
      const expected = Object.hasOwn(c, "json") ? c.json : c.text;
      let actual = raw;
      if (Object.hasOwn(c, "json")) {
        try {
          actual = JSON.parse(raw);
        } catch {
          return { ok: false, index, status: r.status, reason: "invalid JSON" };
        }
      }
      if (r.status !== c.status || !isDeepStrictEqual(actual, expected))
        return {
          ok: false,
          index,
          status: r.status,
          reason: r.status !== c.status ? "status" : "content",
          body: digest(raw),
        };
    } catch (e) {
      return {
        ok: false,
        index,
        reason: e.name === "TimeoutError" ? "timeout" : "unreachable",
      };
    }
  }
  return { ok: true };
}
async function listen(server, port = 0) {
  server.listen(port, host);
  await once(server, "listening");
  return server.address().port;
}
async function stop(slot) {
  if (!slot || slot.closed) return;
  slot.child.kill("SIGTERM");
  await Promise.race([slot.done, delay(1200, 0, { ref: false })]);
  if (!slot.closed) {
    slot.child.kill("SIGKILL");
    await slot.done;
  }
}
async function launch(entry, dir, startup) {
  const tmp = createServer();
  const port = await listen(tmp);
  await new Promise((resolve) => tmp.close(resolve));
  const args = entry.argv.map((a) =>
    a.replaceAll("{port}", String(port)).replaceAll("{node}", process.execPath),
  );
  const child = spawn(args[0], args.slice(1), {
    cwd: dir,
    env: { PATH: process.env.PATH, PORT: String(port), HOST: host },
    stdio: "ignore",
  });
  const slot = { child, port, name: entry.name, closed: false, inflight: 0 };
  slot.done = new Promise((resolve) => {
    const finish = () => {
      slot.closed = true;
      resolve();
    };
    child.once("error", finish);
    child.once("exit", finish);
  });
  const deadline = performance.now() + startup;
  while (!slot.closed && performance.now() < deadline) {
    try {
      const r = await fetch("http://" + host + ":" + port + "/", {
        method: "HEAD",
        redirect: "manual",
        signal: AbortSignal.timeout(300),
      });
      await r.body?.cancel();
      return slot;
    } catch {
      await delay(50);
    }
  }
  await stop(slot);
  return slot;
}
export async function supervise(config, dir, notify = () => {}) {
  const m = validate(config),
    timeout = m.timeout ?? 1200;
  const token = randomUUID();
  let candidate,
    current,
    closing = false,
    busy = false,
    strikes = 0;
  const events = [],
    history = [];
  function emit(type, detail = {}) {
    const event = {
      sequence: events.length ? events.at(-1).sequence + 1 : 1,
      type,
      ...detail,
    };
    events.push(event);
    if (events.length > 512) events.shift();
    notify(event);
  }
  const server = createServer((req, res) => {
    const target =
      req.headers["x-xorath-probe"] === token ? candidate : current;
    delete req.headers["x-xorath-probe"];
    if (!target || target.closed) {
      res.writeHead(503).end("Service unavailable");
      return;
    }
    target.inflight++;
    let counted = true;
    const release = () => {
      if (counted) {
        counted = false;
        target.inflight--;
      }
    };
    res.once("finish", release);
    res.once("close", release);
    const upstream = request(
      {
        host,
        port: target.port,
        method: req.method,
        path: req.url,
        headers: {
          ...req.headers,
          host: host + ":" + target.port,
          connection: "close",
        },
        agent: false,
      },
      (response) => {
        res.writeHead(response.statusCode, response.headers);
        response.on("aborted", () => res.destroy());
        response.pipe(res);
      },
    );
    upstream.setTimeout(15000, () => upstream.destroy());
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502).end();
      else res.destroy();
    });
    res.on("close", () => upstream.destroy());
    req.pipe(upstream);
  });
  const port = await listen(server, m.port ?? 0);
  const health = async () =>
    probe(port, [...m.checks, ...(m.after ?? [])], timeout);
  async function drain(slot) {
    const end = performance.now() + 15000;
    while (slot.inflight && performance.now() < end) await delay(25);
    await stop(slot);
  }
  async function attempt(index) {
    const entry = m.commands[index],
      old = current;
    emit("testing", { name: entry.name });
    const next = await launch(entry, dir, m.startup ?? 5000);
    try {
      const result = next.closed
        ? { ok: false, reason: "exit" }
        : await probe(next.port, m.checks, timeout);
      if (!result.ok || closing) {
        emit("rejected", { name: entry.name, result });
        return false;
      }
      candidate = next;
      emit("canary", { name: entry.name });
      for (let i = 0; i < 3; i++) {
        const gate = await probe(
          port,
          [...m.checks, ...(m.after ?? [])],
          timeout,
          token,
        );
        if (!gate.ok || next.closed || closing) {
          emit("rollback", { name: entry.name, gate });
          return false;
        }
        await delay(70);
      }
      current = next;
      emit("probation", { name: next.name });
      for (let i = 0; i < 3; i++) {
        await delay(100);
        const gate = await health();
        if (!gate.ok || next.closed || closing) {
          current = old;
          emit("rollback", { name: next.name, gate, stage: "probation" });
          return false;
        }
      }
      emit("promoted", { name: next.name });
      await drain(old);
      return true;
    } finally {
      candidate = null;
      if (current !== next) await drain(next);
    }
  }
  async function repair(indices) {
    if (busy || closing) return false;
    busy = true;
    try {
      for (const index of indices)
        if (!closing && (await attempt(index))) return true;
      emit("exhausted");
      return false;
    } finally {
      busy = false;
    }
  }
  try {
    current = await launch(m.commands[0], dir, m.startup ?? 5000);
    emit("started", { name: current.name, port });
  } catch (e) {
    server.close();
    throw e;
  }
  async function watch(signal) {
    while (!closing && !signal.aborted) {
      const r = await health();
      strikes = r.ok ? 0 : strikes + 1;
      if (strikes >= 2 && !busy) {
        const now = performance.now();
        while (history.length && now - history[0] > 60000) history.shift();
        if (history.length < (m.attempts ?? 3)) {
          history.push(now);
          emit("incident", { result: r });
          const order = m.commands
            .map((_, i) => i)
            .sort(
              (i, j) =>
                Number(m.commands[j].name === current.name) -
                Number(m.commands[i].name === current.name),
            );
          await repair(order);
        } else emit("circuit-open");
        strikes = 0;
      }
      await delay(m.interval ?? 500, undefined, { signal }).catch(() => {});
    }
  }
  return {
    port,
    events,
    health,
    watch,
    repair,
    terminateOwnedChild() {
      if (!current.closed) current.child.kill("SIGKILL");
    },
    get name() {
      return current.name;
    },
    async close() {
      closing = true;
      while (busy) await delay(30);
      server.close();
      server.closeAllConnections();
      await stop(current);
    },
  };
}
