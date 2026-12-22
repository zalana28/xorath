import { batchSummary } from "./batchEvidence.ts";
import Fastify from "fastify";
import cookie from "@fastify/cookie";
import files from "@fastify/static";
import ws from "@fastify/websocket";
import { Queue, Worker } from "bullmq";
import { db, setup, reserve, settle } from "./db.ts";
import {
  challenge,
  environment,
  hash,
  randomEdit,
  SHA,
  validate,
  withPlatform,
  workspace,
  type Edit,
} from "./engine.ts";
import { benchmark } from "./strategy.ts";
import { seal, verify } from "./evidence.ts";
import { connect } from "virtax";
import { ready, reconcile } from "./virtax.ts";
import { randomUUID, randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import type { WebSocket } from "ws";
const port = Number(process.env.PORT || 4317);
const app = Fastify({ bodyLimit: 4096, logger: false });
const connection = {
  host: "127.0.0.1",
  port: Number(process.env.REDIS_PORT || 6387),
  password: process.env.REDIS_PASS,
};
await setup();
const guard = await db.connect();
if (
  !(await guard.query("SELECT pg_try_advisory_lock(3026995) AS ok")).rows[0].ok
)
  throw Error("Another Forkline controller is active");
// A job's scope is durable before the first network operation. Reconcile
// only those scopes left by our controller, never a cluster-wide sweep.
const interrupted = await db.query(
  "SELECT id,platform,reserved FROM fl_runs WHERE state IN ('running','queued')",
);
for (const job of interrupted.rows) {
  const scope = "fl-" + job.id;
  const recorded = await db.query(
    "SELECT detail FROM fl_audit WHERE id=$1 AND action='Scope reserved'",
    [job.id],
  );
  if (job.platform === "virtax" && recorded.rowCount) {
    const saved = recorded.rows[0].detail;
    if (
      !ready() ||
      saved.session !== scope ||
      saved.endpoint !== hash(process.env.VIRTAX_API!)
    )
      throw Error("Recovery requires the same authorized cluster");
    const client = await connect();
    try {
      for (let retry = 0; ; retry++) {
        try {
          await reconcile(client, scope);
          break;
        } catch (e) {
          if (retry >= 3) throw e;
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
    } finally {
      await client.close();
    }
    await db.query(
      "INSERT INTO fl_audit(id,action,detail) VALUES($1,'Recovered empty scope',$2)",
      [job.id, { session: scope }],
    );
  }
  if (job.reserved) await settle(job.id, recorded.rowCount ? job.reserved : 0);
  await db.query(
    "UPDATE fl_runs SET state='failed',error='Controller restarted. Interrupted work was discarded.',updated=NOW() WHERE id=$1",
    [job.id],
  );
}
await db.query(
  "CREATE UNIQUE INDEX IF NOT EXISTS fl_active_session ON fl_runs(owner) WHERE state IN ('queued','running')",
);
const queue = new Queue("forkline-v3", { connection });
const clients = new Map<WebSocket, string>();
type JobState = {
  owner: string;
  events: any[];
  abort: AbortController;
  edit?: Edit;
  kind: string;
  platform: "local" | "virtax";
  limit: number;
  rate: number;
};
const pending = new Map<string, JobState>();
const emit = (owner: string, value: any) => {
  for (const [ws, key] of clients)
    if (owner === key && ws.readyState === 1) ws.send(JSON.stringify(value));
};
const worker = new Worker(
  "forkline-v3",
  async (job) => {
    const id = String(job.id),
      state = pending.get(id);
    if (!state) return;
    const { owner, events, platform, kind, abort, rate } = state;
    const signal = AbortSignal.any([
      abort.signal,
      AbortSignal.timeout(platform === "local" ? 120000 : 1500000),
    ]);
    const notify = (what: string, info: Record<string, unknown> = {}) => {
      const ev = { what, at: new Date().toISOString(), ...info };
      events.push(ev);
      emit(owner, { id, event: ev });
      if (what === "Inventory scope" || what === "Inventory empty")
        void db
          .query("INSERT INTO fl_audit(id,action,detail) VALUES($1,$2,$3)", [
            id,
            what,
            ev,
          ])
          .catch(console.error);
    };
    try {
      signal.throwIfAborted();
      await db.query(
        "UPDATE fl_runs SET state='running',updated=NOW() WHERE id=$1",
        [id],
      );
      const session = "fl-" + id;
      if (platform === "virtax")
        await db.query(
          "INSERT INTO fl_audit(id,action,detail) VALUES($1,'Scope reserved',$2)",
          [id, { session, endpoint: hash(process.env.VIRTAX_API!) }],
        );
      const ctx = { dir: workspace(), notify, signal, session };
      notify("Run started", { kind, platform });
      const result = await withPlatform<unknown>(ctx, platform, async (p) =>
        kind === "challenge"
          ? challenge(ctx, p, state.edit!, 155)
          : benchmark(ctx, p, state.limit),
      );
      signal.throwIfAborted();
      const proof = seal({
        version: "forkline-3",
        id,
        platform,
        dataset: SHA.input,
        controller: environment(),
        events,
        result,
        budget: { reservedCents: rate, executionCap: state.limit },
      });
      verify(proof);
      await db.query(
        "UPDATE fl_runs SET state='completed',events=$1,evidence=$2,updated=NOW() WHERE id=$3",
        [JSON.stringify(events), proof, id],
      );
    } catch (e) {
      const error = abort.signal.aborted
        ? "Cancelled by operator"
        : signal.aborted
          ? "Time limit reached"
          : platform === "virtax"
            ? "Virtax operation failed. Inspect the scoped inventory."
            : "Execution or evidence check failed.";
      if (platform === "local" && !abort.signal.aborted)
        console.error(e instanceof Error ? e.message : "Local error");
      await db.query(
        "UPDATE fl_runs SET state=$1,events=$2,error=$3,updated=NOW() WHERE id=$4",
        [
          abort.signal.aborted ? "cancelled" : "failed",
          JSON.stringify(events),
          error,
          id,
        ],
      );
    } finally {
      if (rate)
        await settle(
          id,
          events.some((e) => e.what === "Inventory scope") ? rate : 0,
        );
      pending.delete(id);
      emit(owner, { id, done: true });
    }
  },
  { connection, concurrency: 1, maxStalledCount: 0 },
);
worker.on("error", (e) => console.error(e.message));
await app.register(cookie);
await app.register(ws);
const session = (req: any) => hash(req.cookies.fl || "");
app.addHook("onRequest", async (req, reply) => {
  const host = req.headers.host;
  if (host !== "127.0.0.1:" + port && host !== "localhost:" + port)
    return reply.code(403).send({ error: "Loopback only" });
  reply
    .header("X-Frame-Options", "DENY")
    .header("Referrer-Policy", "no-referrer")
    .header("X-Content-Type-Options", "nosniff");
  if (!req.url.startsWith("/api")) return;
  reply.header("Cache-Control", "no-store");
  if (req.headers.origin && req.headers.origin !== "http://" + host)
    return reply.code(403).send({ error: "Origin refused" });
  if (req.method === "POST" && req.headers["x-forkline"] !== "1")
    return reply.code(403).send({ error: "Missing request guard" });
  if (req.url !== "/api/status" && !/^[0-9a-f]{64}$/.test(req.cookies.fl || ""))
    return reply.code(401).send({ error: "Session required" });
});
const workers = ["championship/a", "championship/b", "e2e"].map((folder) => {
  const stats = batchSummary("evidence/" + folder);
  if (!stats) throw new Error("Missing batch evidence for " + folder);
  return stats;
});
const archive = new Map<string, any>();
for (const [key, source] of Object.entries({
  "benchmark-verified": "qa/virtax-benchmark-verified",
  "benchmark-verified-repeat": "qa/virtax-benchmark-verified-repeat",
  "benchmark-220127": "qa/virtax-benchmark-220127",
  "benchmark-731042": "qa/virtax-benchmark-731042",
  "benchmark-pilot": "qa/virtax-benchmark-pilot",
  benchmark: "virtax-benchmark",
  challenge: "virtax-challenge",
  "challenge-random": "qa/virtax-random",
  "challenge-custom": "qa/virtax-custom",
  "challenge-minimum": "qa/virtax-500000",
  "challenge-maximum": "qa/virtax-999999",
  "challenge-first": "virtax-first",
  "challenge-last": "virtax-last",
  "challenge-repeat": "virtax-repeat",
})) {
  const kind = key.split("-")[0];
  const path = "evidence/" + source + ".json";
  if (!existsSync(path)) continue;
  const evidence = JSON.parse(readFileSync(path, "utf8"));
  verify(evidence);
  const { id, platform, result, events } = evidence.record;
  if (platform !== "virtax" || kind !== result.kind)
    throw Error("Wrong archive entry");
  archive.set(key, {
    key,
    id,
    state: "completed",
    archived: true,
    kind,
    platform,
    events,
    evidence,
  });
}
app.get(
  "/api/archive/:kind",
  async (req, reply) =>
    archive.get((req.params as any).kind) ||
    reply.code(404).send({ error: "Missing archive" }),
);
app.get("/api/status", async (req, reply) => {
  if (!/^[0-9a-f]{64}$/.test(req.cookies.fl || ""))
    reply.setCookie("fl", randomBytes(32).toString("hex"), {
      sameSite: "strict",
      path: "/",
      httpOnly: true,
      maxAge: 604800,
    });
  return {
    archive: Array.from(archive.keys()),
    workers,
    virtax: ready(),
    platform: process.platform,
    version: "3.1.0",
  };
});
app.get("/api/live", { websocket: true }, (ws, req) => {
  clients.set(ws, session(req));
  ws.on("close", () => clients.delete(ws));
});
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
app.post("/api/runs", async (req, reply) => {
  const b = req.body as any,
    key = String(req.headers["idempotency-key"]),
    owner = session(req);
  if (
    !uuid.test(key) ||
    !b ||
    (b.kind === "challenge" && "limit" in Object(b)) ||
    Object.keys(b).some(
      (k) => !["kind", "platform", "edit", "limit"].includes(k),
    ) ||
    !["challenge", "benchmark"].includes(b.kind) ||
    !["local", "virtax"].includes(b.platform)
  )
    return reply.code(422).send({ error: "Invalid request" });
  const existing = (
    await db.query(
      "SELECT id,kind,platform FROM fl_runs WHERE owner=$1 AND dedupe=$2",
      [owner, key],
    )
  ).rows[0];
  if (existing)
    return existing.kind === b.kind && existing.platform === b.platform
      ? { id: existing.id }
      : reply.code(409).send({ error: "Idempotency conflict" });
  if (b.platform === "virtax" && !ready())
    return reply.code(409).send({ error: "No authorized Virtax cluster" });
  if (
    Array.from(pending.values()).some((x) => x.owner === owner) ||
    pending.size >= 4
  )
    return reply
      .code(409)
      .send({ error: "Wait for the active run or cancel it." });
  let edit: Edit | undefined;
  if (b.kind === "challenge") {
    try {
      edit = b.edit === undefined ? randomEdit() : validate(b.edit);
    } catch (e) {
      return reply.code(422).send({ error: (e as Error).message });
    }
  } else if (
    !Number.isInteger(b.limit) ||
    b.limit < 34 ||
    b.limit > 46 ||
    b.edit
  )
    return reply.code(422).send({ error: "Choose a run limit from 34 to 46" });
  const id = randomUUID(),
    rate =
      b.platform === "virtax"
        ? Math.ceil(Number(process.env.VIRTAX_MAX_CENTS_PER_HOUR) / 2)
        : 0;
  if (rate)
    try {
      await reserve(
        "virtax",
        id,
        Number(process.env.VIRTAX_RUN_CAP_CENTS),
        rate,
      );
    } catch {
      return reply.code(409).send({ error: "Insufficient cost reserve" });
    }
  try {
    await db.query(
      "INSERT INTO fl_runs (id,owner,dedupe,kind,platform,state,reserved) VALUES($1,$2,$3,$4,$5,'queued',$6)",
      [id, owner, key, b.kind, b.platform, rate],
    );
  } catch (err: any) {
    if (rate) await settle(id, 0);
    if (err.code !== "23505") throw err;
    const same = (
      await db.query(
        "SELECT id,kind,platform FROM fl_runs WHERE owner=$1 AND dedupe=$2",
        [owner, key],
      )
    ).rows[0];
    if (same?.kind === b.kind && same.platform === b.platform)
      return { id: same.id };
    return reply.code(409).send({ error: "Session is busy" });
  }
  pending.set(id, {
    owner,
    edit,
    events: [],
    abort: new AbortController(),
    platform: b.platform,
    kind: b.kind,
    limit: b.kind === "challenge" ? 4 : b.limit,
    rate,
  });
  try {
    await queue.add(
      "execute",
      { id },
      { jobId: id, removeOnComplete: true, removeOnFail: 20 },
    );
  } catch {
    pending.delete(id);
    if (rate) await settle(id, 0);
    await db.query(
      "UPDATE fl_runs SET state='failed',error='Queue unavailable' WHERE id=$1",
      [id],
    );
    return reply.code(503).send({ error: "Queue unavailable" });
  }
  return reply.code(202).send({ id });
});
app.get(
  "/api/runs",
  async (req) =>
    (
      await db.query(
        "SELECT id,created,kind,platform,state,updated FROM fl_runs WHERE owner=$1 ORDER BY created DESC LIMIT 100",
        [session(req)],
      )
    ).rows,
);
app.get("/api/runs/:id", async (req, reply) => {
  const { id } = req.params as { id: string };
  const r =
    uuid.test(id) &&
    (
      await db.query(
        "SELECT id,created,updated,state,error,events,kind,platform,evidence FROM fl_runs WHERE owner=$1 AND id=$2",
        [session(req), id],
      )
    ).rows[0];
  if (!r) return reply.code(404).send({ error: "Run not found" });
  if (r.evidence) verify(r.evidence);
  if (pending.has(id)) r.events = pending.get(id)!.events;
  return r;
});
app.post("/api/runs/:id/cancel", async (req, reply) => {
  const { id } = req.params as { id: string },
    s = pending.get(id);
  if (s?.owner === session(req)) s.abort.abort();
  else if (
    !uuid.test(id) ||
    !(
      await db.query("SELECT id FROM fl_runs WHERE id=$1 AND owner=$2", [
        id,
        session(req),
      ])
    ).rowCount
  )
    return reply.code(404).send({ error: "Not found" });
  return { id };
});
if (existsSync("out/index.html"))
  await app.register(files, { root: resolve("out") });
await app.listen({ host: "127.0.0.1", port });
console.log("Forkline listening on http://127.0.0.1:" + port);
async function shutdown() {
  for (const s of pending.values()) s.abort.abort();
  for (const ws of clients.keys()) ws.close();
  await worker.close();
  await queue.close();
  await app.close();
  guard.release();
  await db.end();
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
