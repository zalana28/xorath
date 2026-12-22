import assert from "node:assert/strict";
import { ms } from "./contract.mjs";
export async function inspect(x, t, digest, mode) {
  const s = (await x.rpc(t.vm, "status")).reply;
  assert.equal(s.machine, t.vm.id);
  assert.equal(s.mode, mode);
  const a = (await x.rpc(t.vm, "audit")).reply;
  assert.equal(a.integrity, "ok");
  assert.equal(a.digest, digest, "Stale ledger");
  return a.count;
}
// While an epoch is moving, the gateway journals all arrivals past the
// sealed watermark. No new rows can reach a backend except via the drainer.
export async function transfer(
  x,
  from,
  to,
  digest,
  { fault = false, checkpoint, resume = false, interrupt } = {},
) {
  const start = performance.now(),
    events = [];
  const mark = (name) => events.push({ name, ms: ms(start) });
  const log = { from: from?.vm.id ?? null, to: to.vm.id, digest, events };
  const mode = async (t) => (await x.rpc(t.vm, "status")).reply.mode;
  async function route(t, rollback = false) {
    const at = performance.now();
    const r = await x.route(t.vm);
    mark(rollback ? "rollback-route" : "route");
    if (!rollback) interrupt?.("route");
    const health = await x.ready(t.vm, t.token);
    assert.equal(health.mode, "staged");
    const denied = await x.request("/payments", t.token, {
      machine: t.vm.id,
      rows: [],
    });
    assert.equal(denied.status, 409);
    const check = await x.request("/audit", t.token);
    assert.equal(check.machine, t.vm.id);
    assert.equal(check.digest, digest);
    assert.equal(check.integrity, "ok");
    mark("network-audit");
    if (!rollback) {
      if (checkpoint) checkpoint({ ...log, route: r });
      if (fault) throw Error("Injected post-route failure");
    }
    await x.rpc(t.vm, "activate", { digest });
    if (!rollback) interrupt?.("activated");
    const active = await x.ready(t.vm, t.token);
    assert.equal(active.mode, "active");
    mark("active");
    return {
      ...r,
      blocked: denied.status,
      confirmed: active,
      activationMs: ms(at),
    };
  }
  try {
    log.count = await inspect(x, to, digest, "staged");
    mark("preflight");
  } catch (error) {
    if (resume || !from || !error.message.includes("Stale ledger")) throw error;
    await inspect(x, from, digest, "active");
    mark("reject-stale");
    return { ...log, outcome: "rejected", elapsedMs: ms(start) };
  }
  if (from) {
    await inspect(x, from, digest, resume ? "staged" : "active");
    if (!resume) await x.rpc(from.vm, "demote");
    if (!resume) interrupt?.("fence");
    mark(resume ? "resume-fenced" : "fence");
  }
  try {
    if (from) await inspect(x, from, digest, "staged");
    await inspect(x, to, digest, "staged");
    mark("sealed");
    log.route = await route(to);
    log.outcome = "promoted";
  } catch (e) {
    if (!from) throw e;
    if ((await mode(to)) === "active") await x.rpc(to.vm, "demote");
    await inspect(x, from, digest, "staged");
    log.route = await route(from, true);
    log.outcome = "rolled-back";
    log.reason = e.message;
  }
  log.elapsedMs = ms(start);
  return log;
}
