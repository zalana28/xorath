import { cluster, scope, withImage } from "../../immortal/infra.mjs";
import { cas, read, sleep } from "../journal.mjs";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, unlinkSync } from "node:fs";
import { GiB } from "../../immortal/node_modules/virtax/dist/index.js";
import { encode, checkBranches, verifyRace, hash } from "./validation.mjs";
import assert from "node:assert/strict";
const n = Number(process.argv[2]),
  dir = process.argv[3];
assert([2, 8].includes(n) && /^[a-z0-9-]+$/.test(dir));
assert.equal(process.env.FORKLINE_LAB, "isolated");
process.env.VIRTAX_IMAGE =
  "docker.io/library/node@sha256:94e2ee3f505eff24c7ce2b866a6df9285f9652c42c9beefd1070ec3effc13e1f";
process.env.IMMORTAL_PORT = "31415";
process.env.IMMORTAL_UPSTREAM = "31416";
const start = performance.now();
mkdirSync(dir);
const save = (name, data) =>
  writeFileSync(dir + "/" + name + ".json", JSON.stringify(data) + "\n", {
    flag: "wx",
  });
function announce(phase, data) {
  console.log(
    JSON.stringify({
      phase,
      ms: Math.round(performance.now() - start),
      ...data,
    }),
  );
}
const names = ["café", "bravo"];
const prefix = Array.from({ length: 64 }, (_, i) => [
  names[i % 2],
  "ref-" + i,
  randomInt(100, 50000),
]);
const [tenant, key, cents] = prefix[0];
const tail = [
  [tenant, key, cents],
  [tenant, key, cents + 1],
  [names[1], key, cents],
  [tenant, "q", 555],
  [tenant, "q", 555],
];
const text = encode(tail),
  offset = Buffer.from(text).indexOf(0xc3) + 1;
const plans = Array.from({ length: n }, (_, i) => [
  n === 2 || !!(i & 4),
  n === 2 || !!(i & 2),
  !!(i & 1),
]);
for (let i = n - 1; i > 0; i--) {
  const j = randomInt(i + 1);
  [plans[i], plans[j]] = [plans[j], plans[i]];
}
const r = {
  n,
  run: "fork-" + randomUUID(),
  prefix,
  tail,
  plans,
  sourceHashes: {},
};
const stop = async (x, vm) => {
  const m = await x.c.machine.get(vm);
  if (!["stopped", "hibernated"].includes(m.phase)) {
    await x.c.machine.stop(vm, { force: true });
    await x.c.machine.until(vm, "stopped", { signal: x.signal });
  }
};
async function waitPhase(x, vm, phase) {
  for (let i = 0; i < 15; i++) {
    let info;
    try {
      info = await x.rpc(vm, "ping");
    } catch (e) {
      if ((await x.c.machine.get(vm)).phase !== "running")
        throw Error("Python VM stopped");
      if (i === 14) throw e;
    }
    if (info?.reply.phase === phase) return info;
    await sleep(100);
  }
  throw Error("guest timeout at " + phase);
}
await withImage(dir, async (base) => {
  const session = scope(dir + "/session");
  const x = await cluster(base, session, {}),
    { c, signal } = x;
  const labels = { immortal: session },
    common = { name: session + "-origin", labels };
  try {
    const network = await c.network.create(common);
    const disk = await c.disk.copy(base.disk, common);
    await c.waitForReady(disk, { signal });
    const vm = await c.machine.create({
      ...common,
      from: { ...base, disk: disk.id },
      cpus: 1,
      memory: GiB(1),
      devices: [
        c.machine.device.net({
          name: "main",
          network,
          egress: [{ action: "deny", to: "0.0.0.0/0" }],
        }),
      ],
      services: [{ service: "xorath-recorder" }],
      workdir: "/tmp",
      user: "10001",
      command: ["/bin/sh"],
      args: [
        "-c",
        "while [ ! -f /experiment/immortal ];do sleep 0.05;done;cd /experiment && exec python3 -Bu example.py",
      ],
    });
    r.source = vm.id;
    await c.machine.until(vm, "running", { signal });
    const root = async (cmd) =>
      assert.equal(
        (await c.machine.exec(vm, ["/bin/sh", "-c", cmd], { user: "root" }))
          .code,
        0,
      );
    await root("mkdir /experiment && chown 10001:10001 /experiment");
    for (const [name, data] of Object.entries({
      "job.json": JSON.stringify({ prefix, plans, offset }),
      "tail.ndjson": text,
      "example.py": readFileSync("example.py", "utf8"),
      "vmfork.py": readFileSync("vmfork.py", "utf8"),
    })) {
      const path = "/experiment/" + name;
      await c.machine.fs.write(vm, path, data, { mode: 0o644 });
      assert.equal(
        Buffer.from(await c.machine.fs.read(vm, path)).toString(),
        data,
      );
      r.sourceHashes[name] = hash(data);
    }
    await c.machine.fs.write(vm, "/experiment/.key", randomUUID(), {
      mode: 0o600,
    });
    await root("cd /experiment && chown 10001:10001 .key && mv .key immortal");
    r.parked = (await waitPhase(x, vm, "parked")).reply;
    announce("parked", { source: r.source, pid: r.parked.pid, offset });
    await x.rpc(vm, "source", { machine: vm.id });
    r.portBefore = await x.route(vm);
    r.before = await x.ready(vm, "probe");
    assert.equal((await x.rpc(vm, "drain")).reply.phase, "drained");
    const point = await x.capture(vm);
    r.point = point.id;
    await stop(x, vm);
    announce("captured", { point: point.id });
    const branches = [];
    for (let j = 0; j < n; j += 4) {
      const batch = await Promise.allSettled(
        plans.slice(j, j + 4).map(async (_, k) => {
          const index = j + k;
          const { vm: child, disk, network } = await x.open(point);
          const args = {
            machine: child.id,
            index,
            seed: randomBytes(32).toString("hex"),
          };
          await x.rpc(child, "assign", args);
          const { events, reply } = await waitPhase(x, child, "proposed");
          let reassigned = true;
          try {
            await x.rpc(child, "assign", args);
          } catch (e) {
            if (!String(e).includes("invalid operation")) throw e;
            reassigned = false;
          }
          announce("resumed", { index, vm: child.id, pid: reply.pid });
          return { vm: child.id, disk, network, events, reply, reassigned };
        }),
      );
      for (const b of batch) {
        if (b.status === "rejected") throw b.reason;
        branches.push(b.value);
      }
    }
    r.branches = branches;
    const winner = checkBranches(r);
    const owned = await cas(r.run, "0", {
      vm: winner.vm,
      receipt: winner.reply.receipt,
    });
    assert(owned);
    r.owner = await read(r.run);
    assert.equal(r.owner.rev, owned.rev);
    const losing = branches.filter((b) => b !== winner);
    r.secondClaim = await cas(r.run, "0", {
      vm: losing[0].vm,
      receipt: losing[0].reply.receipt,
    });
    assert.equal(r.secondClaim, null);
    const selected = await c.machine.get(winner.vm);
    await x.rpc(selected, "publish", {
      machine: winner.vm,
      receipt: winner.reply.receipt,
    });
    r.portAfter = await x.route(selected);
    await Promise.all(
      losing.map(async (b) => {
        const child = await c.machine.get(b.vm);
        await stop(x, child);
        await c.machine.remove(child);
      }),
    );
    r.after = await x.ready(selected, "probe");
    r.surviving = (await c.machine.list({ labels }))
      .filter((m) => m.phase === "running")
      .map((m) => m.id);
    r.elapsed = Math.round(performance.now() - start);
    announce("served", {
      machine: r.after.machine,
      port: r.portAfter.port,
      receipt: r.after.receipt,
    });
  } finally {
    try {
      await x.clear();
      unlinkSync(dir + "/session");
    } finally {
      await c.close();
    }
  }
});
r.closed = true;
const summary = verifyRace(r);
save("result", r);
announce("verified", summary);
