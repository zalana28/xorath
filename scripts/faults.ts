import { connect, type OciMachine, type Network } from "virtax";
import { randomUUID, randomInt } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import {
  createVirtax,
  validateSchema,
  oneRetry,
  checkTransfer,
  confirmHook,
  usablePoint,
} from "../src/virtax.ts";
import {
  workspace,
  hash,
  checkFile,
  SHA,
  amount,
  group,
} from "../src/engine.ts";
assert.equal(
  process.env.FORKLINE_LAB,
  "isolated",
  "Use only in the dedicated test cluster",
);
const session = "fl-" + randomUUID(),
  labels = { forkline: session },
  signal = AbortSignal.timeout(600000);
const notify = (what: string, info: any = {}) =>
  console.log(JSON.stringify({ at: new Date().toISOString(), what, ...info }));
const dir = workspace(),
  p = createVirtax({ dir, session, signal, notify }),
  c = await connect();
const fs = c.machine.fs,
  path = "/experiment/";
const txt = async (vm: OciMachine, k: string) =>
  Buffer.from(await fs.read(vm, path + k)).toString();
const cmd = async (vm: OciMachine, args: string[]) =>
  c.machine.exec(vm, args, { user: "root", signal });
const shell = async (vm: OciMachine, s: string) =>
  c.machine.exec(vm, ["/bin/sh", "-c", "cd /experiment && " + s], {
    user: "10001",
    signal,
  });

const done = async (vm: OciMachine) => {
  await c.machine.stop(vm, { force: true });
  await c.machine.until(vm, "stopped", { signal });
  await c.machine.remove(vm, { disks: "all" });
};
const net = () => c.network.create({ labels });
try {
  await p.prepare();
  const [pt] = await c.point.list({ labels });
  assert(pt.kind === "oci" && pt.ready);
  async function fork(network: Network, deny = true) {
    const disk = await c.disk.copy(pt.disks.boot!, { labels });
    await c.waitForReady(disk, { signal });
    const vm = await c.machine.create({
      labels,
      from: await c.image.point(pt as import("virtax").OciPoint, {
        disk,
        signal,
      }),
      devices: [
        c.machine.device.net({
          name: "main",
          network,
          egress: deny ? [{ action: "deny", to: "0.0.0.0/0" }] : [],
        }),
      ],
    });
    await c.machine.until(vm, "running", { signal });
    await validateSchema(c, vm);
    await confirmHook(c, vm, "after-start-from-point", "P0", signal, notify);
    notify("Probe fork", {
      machine: vm.id,
      disk: disk.id,
      point: pt.id,
      network: network.id,
      deny,
    });
    return vm;
  }
  const joint = await net(),
    a = await fork(joint, false),
    b = await fork(await net()),
    d = await fork(joint, false);
  assert.equal(await txt(a, "P0"), await txt(b, "P0"));
  await fs.write(a, path + "sentinel", "private");
  assert(
    (await fs.exists(a, path + "sentinel")) &&
      !(await fs.exists(b, path + "sentinel")),
  );
  notify("T02", {
    shared: await txt(b, "P0"),
    distinctDisks: true,
    sentinelIsolated: true,
  });
  const busy = readFileSync("/usr/bin/busybox");
  for (const m of [a, b, d])
    await fs.write(m, path + "busybox", busy, { mode: 0o755 });
  const addr = async (m: OciMachine) => (await c.machine.net(m, "main")).ip;
  const ping = async (m: OciMachine, ip: string) => {
    const r = await cmd(m, [
      path + "busybox",
      "ping",
      "-c",
      "1",
      "-W",
      "2",
      "-w",
      "3",
      ip,
    ]);
    if (r.code > 1 || r.errors.length)
      console.error(Buffer.from(r.errors).toString().slice(0, 120));
    assert([0, 1].includes(r.code));
    return r.code === 0;
  };
  const outbound = async (m: OciMachine) => {
    const r = await cmd(m, [
      path + "busybox",
      "wget",
      "-T",
      "4",
      "-qO-",
      "http://10.0.2.2:5260/ready",
    ]);
    if (r.code !== 0)
      notify("Control unreachable", {
        machine: m.id,
        exit: r.code,
        error: Buffer.from(r.errors).toString().slice(0, 60),
      });
    if (r.code === 0)
      assert.equal(Buffer.from(r.output).toString().trim(), "forkline-ok");
    return r.code === 0;
  };
  const status = {
    same: await ping(a, await addr(d)),
    other: await ping(a, await addr(b)),
    reverse: await ping(b, await addr(a)),
    allowed: await outbound(a),
    denied: await outbound(b),
  };
  notify("Network controls", status);
  assert.deepEqual(status, {
    same: true,
    other: false,
    reverse: false,
    allowed: true,
    denied: false,
  });
  notify("T03", status);
  await done(d);
  await fs.write(a, path + "schema", "txn-v1/agg-v99");
  await assert.rejects(validateSchema(c, a), /Incompatible checkpoint schema/);
  assert(!(await fs.exists(a, path + "start")));
  await done(a);
  notify("Schema rejected", { beforeStart: true });
  const source = Buffer.from(await fs.read(b, path + "runner"));
  checkTransfer(source, process.env.FORKLINE_RUNNER_SHA256!);
  const altered = Buffer.from(source);
  altered[256] ^= 1;
  await fs.write(b, path + "altered", altered);
  assert.throws(
    () =>
      checkTransfer(Buffer.from(altered), process.env.FORKLINE_RUNNER_SHA256!),
    /digest/,
  );
  const copy = Buffer.from(await fs.read(b, path + "altered"));
  assert.throws(
    () => checkTransfer(copy, process.env.FORKLINE_RUNNER_SHA256!),
    /digest/,
  );
  const cases = [
    "empty",
    "single",
    "overflow",
    "sparse",
    "tail",
    "million",
    "reverse",
    "hidden",
  ];
  for (const label of cases) {
    const count = (
      {
        empty: 0,
        single: 1,
        overflow: 50000,
        sparse: 3,
        tail: 1001,
        million: 1000000,
        reverse: 1000000,
        hidden: 30337,
      } as any
    )[label];
    const sums = new Map<number, [number, number]>();
    const lines = [];
    for (let i = 0; i < count; i++) {
      const idx = label === "reverse" ? count - 1 - i : i;
      let g = group(idx),
        v = amount(idx);
      if (label === "single") {
        g = 0;
        v = 1;
      }
      if (label === "overflow") {
        g = 999;
        v = 100000;
      }
      if (label === "sparse") {
        g = [0, 999, 0][i];
        v = [1, 7, 2][i];
      }
      if (label === "hidden") {
        g = randomInt(100) < 93 ? 777 : randomInt(1000);
        v = randomInt(1, 100001);
      }
      lines.push(i + "," + g + "," + v + "\n");
      const pair = sums.get(g) || [0, 0];
      pair[0]++;
      pair[1] += v;
      sums.set(g, pair);
    }
    const expected = [...sums]
      .sort(([a], [b]) => a - b)
      .map(([g, [n, total]]) => [g, n, total].join(",") + "\n")
      .join("");
    const body = lines.join("");
    if (count === 0) assert.equal((await shell(b, ": > fixture.csv")).code, 0);
    else await fs.write(b, path + "fixture.csv", body);
    for (const k of ["hash", "dense", "reference"]) {
      const r = await shell(b, "./runner fixture " + k);
      assert.equal(r.code, 0, Buffer.from(r.errors).toString());
      assert.equal(hash(await txt(b, "fixture.out")), hash(expected));
    }
    notify("Fixture", {
      label,
      count,
      input: hash(body),
      digest: hash(expected),
      variants: 3,
    });
  }
  for (const bad of [
    "0,1000,1\n",
    "0,10,0\n",
    "0,1,100001\n",
    "1,2,1\n",
    "0,1,1",
  ]) {
    await fs.write(b, path + "fixture.csv", bad);
    for (const k of ["hash", "dense"])
      assert.equal((await shell(b, "./runner fixture " + k)).code, 2);
  }
  for (const shift of [-1, 1]) {
    const result = await shell(b, "./runner local " + shift);
    assert.equal(result.code, 2);
    assert.match(Buffer.from(result.errors).toString(), /sequence/);
  }
  notify("T12", {
    valid: 24,
    invalid: 10,
    corruptBinaryRejected: true,
    offsets: [-1, 1],
  });
  await done(b);
  const attempts: string[] = [];
  await oneRetry(async (attempt) => {
    assert.equal((await c.machine.list({ labels })).length, 0);
    const vm = await fork(await net());
    attempts.push(vm.id);
    try {
      assert.equal((await c.machine.list({ labels })).length, 1);
      const timeout = AbortSignal.timeout(attempt === 1 ? 5 : 30000);
      await fs.write(vm, path + "start", "hash 1 1 0\n");
      while (!(await fs.exists(vm, path + "bench.json"))) {
        timeout.throwIfAborted();
        await wait(40);
      }
      timeout.throwIfAborted();
      checkFile(Buffer.from(await fs.read(vm, path + "bench.csv")), SHA.clean);
      assert.equal(await txt(vm, "memory-token"), await txt(vm, "P0"));
    } finally {
      await done(vm);
    }
  }, notify);
  assert.equal(new Set(attempts).size, 2);
  notify("T07", { attempts, overlap: 0, retries: 1 });
  const silent = await fork(await net());
  const detached = await c.machine.removeService(silent, "xorath-recorder");
  assert(!detached.services.some((s) => s.service === "xorath-recorder"));
  notify("Recorder removed", { machine: silent.id });
  const noHook = await c.machine.capture(
    silent,
    { labels },
    { wait: true, signal },
  );
  assert(noHook.ready);
  await assert.rejects(
    confirmHook(
      c,
      silent,
      "before-capture",
      "P0",
      AbortSignal.timeout(3000),
      notify,
    ),
    (e) => {
      const code = (e as any).failure?.code || (e as Error).name;
      notify("Recorder confirmation refused", { code });
      return code === "no-such-service";
    },
  );
  assert(!(await fs.exists(silent, path + "start")));
  const restored = await c.machine.addService(silent, {
    service: "xorath-recorder",
  });
  assert(restored.services.some((s) => s.service === "xorath-recorder"));
  await confirmHook(c, restored, "init", "boot", signal, notify);
  await done(silent);
  await c.point.remove(noHook);
  const clean = await fork(await net());
  await fs.write(clean, path + "start", "dense-block 1 1 0\n");
  while (!(await fs.exists(clean, path + "bench.json"))) {
    signal.throwIfAborted();
    await wait(80);
  }
  checkFile(Buffer.from(await fs.read(clean, path + "bench.csv")), SHA.clean);
  await done(clean);
  notify("T17", { suppressed: true, started: false, recovered: SHA.clean });
  const deadline = Date.now() + 50;
  await wait(90);
  await assert.rejects(usablePoint(c, pt, deadline), /Point expired/);
  notify("Expired Point refused", { point: pt.id });
  await c.point.remove(pt);
  await assert.rejects(c.point.get(pt), (e) => {
    const reason = (e as any).failure?.code;
    notify("Point unavailable", { reason });
    return /not-found|no-point|missing|no-such-point/.test(reason);
  });
  notify("T14", {
    removed: pt.id,
    schemaMismatchRejected: true,
    shiftRejected: 2,
  });
} finally {
  await c.close();
  try {
    await p.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
