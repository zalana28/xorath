import { connect, GiB } from "virtax";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
const svc = "xorath-recorder",
  root = "/experiment/";
export async function reconcile(c, session) {
  if (!/^fl-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(session))
    throw Error("Invalid inventory scope");
  const scope = { labels: { forkline: session } };
  const left = [];
  for (const m of await c.machine.list(scope)) {
    if (m.phase !== "stopped" && m.phase !== "hibernated") {
      await c.machine.stop(m, { force: true });
      await c.machine.until(m, "stopped", {
        signal: AbortSignal.timeout(30000),
      });
    }
    await c.machine.remove(m);
  }
  for (const p of (await c.point.list(scope)).reverse())
    await c.point.remove(p);
  for (const d of await c.disk.list(scope)) await c.disk.remove(d);
  for (const n of await c.network.list(scope)) await c.network.remove(n);
  for (const v of [c.machine, c.network, c.disk, c.point])
    left.push(...(await v.list(scope)).map((r) => r.id));
  if (left.length) throw Error("Remaining inventory " + left.join(","));
}
export async function usablePoint(c, pt, expires) {
  if (Date.now() >= expires) throw Error("Point expired");
  const current = await c.point.get(pt);
  assert(
    current.ready &&
      !current.doubtful &&
      !current.failed &&
      current.kind === "oci",
    "Point unavailable",
  );
  return current;
}
export async function confirmHook(c, vm, hook, stage, signal, notify) {
  const channel = c.machine.service(vm, svc);
  for (let n = 0; n < 8; n++) {
    signal.throwIfAborted();
    const bytes = await channel
      .unary("/forkline.Recorder/Status", new Uint8Array(), { signal })
      .catch(async (e) => {
        if (n === 0)
          console.warn(
            "Guest status pending",
            (await c.machine.get(vm)).phase,
            e.failure?.code,
          );
        const warming =
          hook === "init" && e.failure?.code === "no-such-service";
        if (n === 7 || (!warming && e.failure?.code !== "unreachable")) throw e;
        return null;
      });
    if (!bytes) {
      await wait(500);
      continue;
    }
    const r = JSON.parse(Buffer.from(bytes).toString());
    if (n === 0) console.error("Recorder", r);

    if (r.last === hook && r.stage === stage) {
      notify("Guest hook confirmed", {
        machine: vm.id,
        hook,
        stage,
        seq: r.seq,
      });
      return;
    }
    await wait(250);
  }
  throw Error("Unconfirmed hook " + hook);
}
export async function live({ input, base, worker, branches }) {
  const image = process.env.VIRTAX_IMAGE;
  assert(
    process.env.FORKLINE_ALLOW_VIRTAX === "yes" &&
      process.env.VIRTAX_API_KEY &&
      process.env.VIRTAX_API &&
      /@sha256:[a-f0-9]{64}$/.test(image),
    "Virtax credentials, permission or pinned image missing",
  );
  const name = "fl-" + randomUUID(),
    labels = { forkline: name },
    expires = Date.now() + 300000,
    signal = AbortSignal.timeout(300000),
    hooks = [],
    machines = [];
  console.error("Inventory scope", name);
  const c = await connect();
  let counter = 0;
  const recorded = (vm, hook) =>
    confirmHook(
      c,
      vm,
      hook,
      hook === "init" ? "boot" : "P0",
      signal,
      (_, data) => hooks.push(data),
    );
  async function open(point) {
    signal.throwIfAborted();
    const t = performance.now(),
      label = name + "-" + ++counter;
    if (point) await usablePoint(c, point, expires);
    const net = await c.network.create({ name: label, labels });
    const dev = c.machine.device.net({
      name: "main",
      network: net,
      egress: [{ action: "deny", to: "0.0.0.0/0" }],
    });
    const shared = { name: label, labels, devices: [dev] };
    let vm;
    if (point) {
      const disk = await c.disk.copy(point.disks.boot, {
        name: label,
        labels,
      });
      await c.waitForReady(disk, { signal });
      vm = await c.machine.create({
        ...shared,
        from: await c.image.point(point, { disk, signal }),
      });
    } else {
      const from = await c.image.oci(process.env.VIRTAX_IMAGE, {
        name: label,
        labels,
        signal,
      });
      vm = await c.machine.create({
        ...shared,
        from,
        cpus: 2,
        memory: GiB(2),
        services: [{ service: svc }],
        workdir: "/tmp",
        user: "10001",
        command: ["/bin/sh"],
        args: [
          "-c",
          "while [ ! -f /experiment/ready ]; do sleep 0.05; done; cd /experiment && exec node worker.mjs",
        ],
      });
    }
    await c.machine.until(vm, "running", { signal });
    if (!point) {
      const setup = await c.machine.exec(
        vm,
        [
          "/bin/sh",
          "-c",
          "mkdir -p /experiment && chown 10001:10001 /experiment",
        ],
        { user: "root" },
      );
      assert.equal(setup.code, 0, "Runner workdir setup failed");
    }
    machines.push({ machine: vm.id, network: net.id });
    return vm;
  }
  const fs = c.machine.fs;
  async function put(vm, k, v) {
    await fs.write(vm, root + k, v, { mode: 0o644 });
    assert.equal(
      Buffer.from(await fs.read(vm, root + k)).toString(),
      v,
      "Transfer mismatch",
    );
  }
  async function get(vm, k) {
    const read = async (key) =>
      JSON.parse(Buffer.from(await fs.read(vm, root + key)).toString());
    while (!(await fs.exists(vm, root + k))) {
      signal.throwIfAborted();
      if (await fs.exists(vm, root + "failure"))
        throw Error(await read("failure"));
      if ((await c.machine.get(vm)).phase !== "running")
        throw Error("Guest stopped");
      await wait(200);
    }
    return read(k);
  }
  try {
    const source = await open();
    await put(source, "worker.mjs", worker);
    await put(source, "input.json", input);
    await put(source, "base.mjs", base);
    await recorded(source, "init");
    await put(source, "ready", "1");
    const paused = await get(source, "paused");
    await put(source, "P0", JSON.stringify(paused));
    const point = await c.waitForReady(
      await c.machine.capture(source, { name: name + "-cut", labels }),
      { signal },
    );
    await recorded(source, "before-capture");
    await c.machine.stop(source, { force: true });
    await c.machine.until(source, "stopped", { signal });
    const runs = [];
    for (const code of branches) {
      const vm = await open(point);
      await recorded(vm, "after-start-from-point");
      await put(vm, "branch.mjs", code);
      await put(vm, "resume", "1");
      runs.push(await get(vm, "result"));
    }
    assert.equal(new Set(machines.map((m) => m.machine)).size, 4);
    assert.equal(new Set(machines.map((m) => m.network)).size, 4);
    return {
      runs,
      host: {
        backend: "virtax",
        image,
        session: name,
        point: point.id,
        machines,
        hooks,
        paused,
      },
    };
  } finally {
    try {
      for (let n = 1; n <= 3; n++) {
        try {
          await reconcile(c, name);
          console.error("Inventory empty", name);
          break;
        } catch (e) {
          if (n === 3) throw e;
          await wait(1000 * n);
        }
      }
    } finally {
      await c.close();
    }
  }
}
