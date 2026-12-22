import assert from "node:assert/strict";
import { inspect } from "./cutover.mjs";
export function classify(from, to, route) {
  const key = [from, to, route].join("/");
  switch (key) {
    case "active/staged/source":
      return "start";
    case "staged/staged/source":
      return "resume-before-route";
    case "staged/staged/target":
      return "resume-after-route";
    case "staged/active/target":
      return "confirm-active";
    default:
      throw Error("Unsafe writer or route state: " + key);
  }
}
export async function discover(x, job, from, to) {
  const [s, t, p] = await Promise.all([
    x.rpc(from.vm, "status"),
    x.rpc(to.vm, "status"),
    x.c.port.get(job.port),
  ]);
  assert.equal(s.reply.machine, from.vm.id);
  assert.equal(t.reply.machine, to.vm.id);
  assert.equal(p.id, job.port);
  assert.notEqual(from.vm.id, to.vm.id);
  const route =
    p.to.machine === to.vm.id
      ? "target"
      : p.to.machine === from.vm.id
        ? "source"
        : "unknown";
  const action = classify(s.reply.mode, t.reply.mode, route);
  return { from: s.reply.mode, to: t.reply.mode, route, action };
}
// A previous process may already have committed. Do not route or activate again.
export async function confirmActive(x, job, from, to) {
  await inspect(x, from, job.digest, "staged");
  const count = await inspect(x, to, job.digest, "active");
  const current = await x.c.port.get(job.port);
  assert.equal(current.to.machine, to.vm.id);
  const confirmed = await x.ready(to.vm, to.token);
  assert.equal(confirmed.mode, "active");
  const a = await x.request("/audit", to.token);
  assert.equal(a.machine, to.vm.id);
  assert.equal(a.mode, "active");
  assert.equal(a.digest, job.digest);
  assert.equal(a.integrity, "ok");
  return {
    from: from.vm.id,
    to: to.vm.id,
    outcome: "promoted",
    digest: job.digest,
    count,
    recoveredActive: true,
    events: [{ name: "confirmed-existing-writer" }],
    route: { machine: to.vm.id, id: current.id, port: current.port, confirmed },
  };
}
