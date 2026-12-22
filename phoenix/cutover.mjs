import assert from "node:assert/strict";
import { ms } from "./journal.mjs";

// The caller serializes transfers and supplies the last committed digest.
// Refuse to reopen either writer until the other VM has confirmed its fence.
export async function transfer(x, from, to, digest) {
  const stamp = performance.now(),
    events = [];
  const record = (name, vm, data) =>
    events.push({ name, machine: vm.id, atMs: ms(stamp), ...data });
  async function fence({ vm, token }) {
    const { reply } = await x.rpc(vm, "demote");
    assert.equal(reply.mode, "staged");
    const health = await x.ready(vm, token);
    assert.equal(health.mode, "staged");
    record("fenced", vm);
  }
  async function serve({ vm, token }) {
    const route = await x.route(vm);
    const health = await x.ready(vm, token);
    assert.equal(health.mode, "staged");
    record("routed", vm, { port: route.id });
    const state = await x.request("/audit", token);
    assert.equal(state.machine, vm.id);
    assert.equal(state.status, 200);
    record("audited", vm, { digest: state.digest, count: state.count });
    assert(state.integrity === "ok" && state.wrong === 0);
    if (state.digest !== digest) throw Error("Stale ledger");
    const { reply } = await x.rpc(vm, "activate", { digest });
    assert.equal(reply.mode, "active");
    const live = await x.ready(vm, token);
    assert.equal(live.mode, "active");
    record("active", vm);
  }
  await fence(from);
  try {
    await serve(to);
    return { rolledBack: false, events };
  } catch (e) {
    // Activation may have succeeded even when the response was lost.
    const { reply } = await x.rpc(to.vm, "ping");
    if (reply.mode === "active") await fence(to);
    else
      assert.equal(reply.mode, "staged", "Cannot prove new writer is fenced");
    record("rejected", to.vm, { reason: e.message.slice(0, 100) });
    await serve(from);
    return { rolledBack: true, events };
  }
}
