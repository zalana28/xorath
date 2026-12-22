import {
  readFileSync,
  writeFileSync,
  unlinkSync,
  existsSync,
  openSync,
  closeSync,
  fsyncSync,
} from "node:fs";
import { connect, GiB } from "virtax";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
export async function cluster(base, session, code, existing) {
  assert(/^im-[0-9a-f-]{36}$/.test(session));

  assert(
    process.env.FORKLINE_ALLOW_VIRTAX === "yes" &&
      process.env.VIRTAX_API_KEY &&
      process.env.VIRTAX_API &&
      /@sha256:[a-f0-9]{64}$/.test(process.env.VIRTAX_IMAGE),
    "Require disposable authorized lab",
  );
  const c = await connect();
  const labels = { immortal: session },
    scope = { labels };
  const signal = AbortSignal.timeout(360000);
  let n = 0,
    port = existing;
  console.error("Inventory scope", session);
  async function open(point) {
    const name = session + "-" + ++n;
    const net = await c.network.create({ name, labels });
    const devices = [
      c.machine.device.net({
        name: "main",
        network: net,
        egress: [{ action: "deny", to: "0.0.0.0/0" }],
      }),
    ];
    const shared = { name, labels, devices };
    let vm, disk;
    if (point) {
      disk = await c.disk.copy(point.disks.boot, { name, labels });
      await c.waitForReady(disk, { signal });
      vm = await c.machine.create({
        ...shared,
        from: await c.image.point(point, { disk, signal }),
      });
    } else {
      const copied = await c.disk.copy(base.disk, { name, labels });
      await c.waitForReady(copied, { signal });
      const from = { ...base, disk: copied.id };
      vm = await c.machine.create({
        ...shared,
        from,
        cpus: 1,
        memory: GiB(1),
        services: [{ service: "xorath-recorder" }],
        workdir: "/tmp",
        user: "10001",
        command: ["/bin/sh"],
        args: [
          "-c",
          "while [ ! -f /experiment/immortal ]; do sleep 0.05; done; cd /experiment && exec node guest.mjs",
        ],
      });
    }
    await c.machine.until(vm, "running", { signal });
    if (!point) {
      const result = await c.machine.exec(
        vm,
        ["/bin/sh", "-c", "mkdir /experiment && chown 10001:10001 /experiment"],
        { user: "root" },
      );
      assert.equal(result.code, 0);
      for (const f of [
        "guest.mjs",
        "ledger.mjs",

        "broken/fee.mjs",
        "broken/total.mjs",
      ]) {
        const path = "/experiment/" + f.split("/").at(-1);
        const body = f.startsWith("broken/")
          ? code[f.slice(7, -4)]
          : readFileSync(f, "utf8");
        await c.machine.fs.write(vm, path, body, { mode: 0o644 });
        assert.equal(
          Buffer.from(await c.machine.fs.read(vm, path)).toString(),
          body,
        );
      }
      await c.machine.fs.write(vm, "/experiment/.key", randomUUID(), {
        mode: 0o600,
      });
      const owned = await c.machine.exec(
        vm,
        [
          "/bin/sh",
          "-c",
          "cd /experiment && chown 10001:10001 .key fee.mjs total.mjs && mv .key immortal",
        ],
        { user: "root" },
      );
      assert.equal(owned.code, 0);
    }
    return { vm, network: net.id, disk: disk?.id };
  }
  async function rpc(vm, op, args = {}) {
    const channel = c.machine.service(vm, "xorath-recorder");
    const raw = Buffer.from(JSON.stringify({ op, ...args }));
    const data = await channel.unary("/immortal.Agent/Command", raw, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(120000)]),
    });
    return JSON.parse(Buffer.from(data).toString());
  }
  async function boot() {
    const { vm, network } = await open();
    for (let i = 0; i < 50; i++) {
      try {
        await rpc(vm, "ping");
        break;
      } catch (e) {
        if ((await c.machine.get(vm)).phase !== "running")
          throw Error("Guest stopped");
        if (i === 49) throw e;
        await wait(100);
      }
    }
    return { vm, network };
  }
  const target = (vm) => ({ machine: vm, net: "main", port: 18401 });
  async function route(vm) {
    if (!port)
      port = await c.port.allocate({
        ...scope,
        range: "ports",
        protocol: "tcp",
        port: Number(process.env.IMMORTAL_PORT),
        to: target(vm),
      });
    else port = await c.port.point(port, target(vm));
    const check = await c.port.get(port);
    assert.equal(check.to.machine, vm.id);
    return { id: port.id, port: port.port, machine: check.to.machine };
  }
  async function request(path, token, body) {
    const res = await fetch(
      "http://127.0.0.1:" + Number(process.env.IMMORTAL_UPSTREAM) + path,
      {
        method: body ? "POST" : "GET",
        body: body ? JSON.stringify(body) : undefined,
        headers: { connection: "close", authorization: "Bearer " + token },
        signal: AbortSignal.timeout(path === "/health" ? 280 : 9000),
      },
    );
    return { status: res.status, ...(await res.json()) };
  }
  async function ready(vm, token) {
    let last;
    for (let i = 0; i < 40; i++) {
      try {
        last = await request("/health", token);
        if (last.machine === vm.id) return last;
      } catch (e) {
        last = e.cause?.code || e.message;
      }
      await wait(55);
    }
    throw Error("Ingress unavailable " + JSON.stringify(last));
  }
  async function capture(vm) {
    const p = await c.waitForReady(
      await c.machine.capture(vm, { name: session + "-cut", labels }),
      { signal },
    );
    assert(p.ready && !p.failed && !p.doubtful);
    return p;
  }
  async function clear() {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        for (const p of await c.port.list(scope)) await c.port.release(p);
        const gone = await Promise.allSettled(
          (await c.machine.list(scope)).map(async (m) => {
            if (!["stopped", "hibernated"].includes(m.phase)) {
              await c.machine.stop(m, { force: true });
              await c.machine.until(m, "stopped", {
                signal: AbortSignal.timeout(25000),
              });
            }
            await c.machine.remove(m);
          }),
        );
        for (const r of gone) if (r.status === "rejected") throw r.reason;
        for (const resource of [c.point, c.disk, c.network]) {
          for (const item of (await resource.list(scope)).reverse())
            await resource.remove(item);
        }
        for (const resource of [c.machine, c.point, c.disk, c.network, c.port])
          assert.equal((await resource.list(scope)).length, 0);
        console.error("Inventory empty", session);
        return true;
      } catch (e) {
        if (attempt === 3) throw e;
        await wait(1000);
      }
    }
  }
  return {
    session,
    c,
    signal,
    boot,
    open,
    rpc,
    route,
    request,
    ready,
    capture,
    clear,
  };
}

export function scope(file) {
  const id = "im-" + randomUUID();
  const fd = openSync(file, "wx", 0o600);
  try {
    writeFileSync(fd, id);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  return id;
}
export async function reconcile(dir) {
  for (const f of ["session", "base"]) {
    const file = dir + "/" + f;
    if (!existsSync(file)) continue;
    const x = await cluster(null, readFileSync(file, "utf8"));
    try {
      await x.clear();
      unlinkSync(file);
    } finally {
      await x.c.close();
    }
  }
}
export async function withImage(dir, run) {
  assert(
    process.env.FORKLINE_ALLOW_VIRTAX === "yes" &&
      process.env.FORKLINE_LAB === "isolated" &&
      process.env.VIRTAX_API_KEY &&
      /@sha256:[a-f0-9]{64}$/.test(process.env.VIRTAX_IMAGE),
  );
  const c = await connect();
  const name = scope(dir + "/base"),
    labels = { immortal: name };
  console.error("Base disk scope", name);
  try {
    const image = await c.image.oci(process.env.VIRTAX_IMAGE, {
      name,
      labels,
      signal: AbortSignal.timeout(180000),
    });
    await run(image);
  } finally {
    try {
      for (const d of await c.disk.list({ labels })) await c.disk.remove(d);
      assert.equal((await c.disk.list({ labels })).length, 0);
      unlinkSync(dir + "/base");
    } finally {
      await c.close();
    }
  }
}
