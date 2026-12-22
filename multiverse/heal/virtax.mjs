import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { connect, GiB } from "virtax";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
const svc = "xorath-recorder",
  root = "/experiment/";
import { reconcile, usablePoint, confirmHook } from "../live.mjs";
import { digest } from "./supervisor.mjs";
export async function live(dir = new URL(".", import.meta.url)) {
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
    expires = Date.now() + 420000,
    signal = AbortSignal.timeout(420000),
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
    const label = name + "-" + ++counter;
    if (point) await usablePoint(c, point, expires);
    const net = await c.network.create({ name: label, labels });
    const dev = c.machine.device.net({
      name: "main",
      network: net,
      egress: [{ action: "deny", to: "0.0.0.0/0" }],
    });
    const shared = { name: label, labels, devices: [dev] };
    let vm, copy;
    if (point) {
      const disk = await c.disk.copy(point.disks.boot, {
        name: label,
        labels,
      });
      copy = disk.id;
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
        cpus: 1,
        memory: GiB(1),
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
    machines.push({ machine: vm.id, network: net.id, copy });
    return vm;
  }
  const fs = c.machine.fs;
  async function put(vm, k, v) {
    await fs.write(vm, root + k + ".tmpctl", v, { mode: 0o644 });
    await fs.rename(vm, root + k + ".tmpctl", root + k);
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
    const sources = {};
    const folder = typeof dir === "string" ? dir : fileURLToPath(dir);
    const { files } = JSON.parse(readFileSync(join(folder, "bundle.json")));
    assert(
      files.length <= 25 &&
        files.includes("incident.mjs") &&
        new Set(files).size === files.length,
    );
    const core = ["worker.mjs", "supervisor.mjs"];
    for (const file of files)
      assert(
        /^[a-zA-Z][a-zA-Z0-9_-]*[.](mjs|json|txt|js)$/.test(file) &&
          !core.includes(file),
      );
    for (const file of [...core, ...files]) {
      const contents = readFileSync(
        core.includes(file)
          ? new URL(file, import.meta.url)
          : join(folder, file),
        "utf8",
      );
      assert(Buffer.byteLength(contents) < 750000);
      sources[file] = digest(contents);
      await put(source, file, contents);
    }
    await recorded(source, "init");
    await put(source, "ready", "1");
    const paused = await get(source, "paused");
    await put(source, "P0", JSON.stringify(paused));
    const point = await c.waitForReady(
      await c.machine.capture(source, { name: name + "-cut", labels }),
      { signal },
    );
    await recorded(source, "before-capture");
    console.error("Point ready", point.id);
    const host = {
      session: name,
      point: point.id,
      image,
      paused,
      source: source.id,
      hooks,
      machines,
    };
    async function fork(plan) {
      const start = performance.now();
      const vm = await open(point);
      await recorded(vm, "after-start-from-point");
      await put(vm, "resume", JSON.stringify(plan));
      const result = await get(vm, "result");
      const wall = performance.now() - start;
      const ref = machines.find((m) => m.machine === vm.id);
      await c.machine.stop(vm, { force: true });
      await c.machine.until(vm, "stopped", { signal });
      await c.machine.remove(vm, { disks: "all" });
      await c.network.remove(ref.network);
      return { ...result, machine: vm.id, wall };
    }
    const trials = [];
    let plan;
    for (const index of paused.commands.keys()) {
      const test = async () => {
        const trial = await fork({ index, apply: false });
        assert.equal(digest(trial.nonce), paused.commitment);
        assert.equal(trial.initial, paused.initial);
        assert.equal(trial.port, paused.port);
        assert.deepEqual(trial.plan, { index, apply: false });
        console.error("Trial", index, trial.accepted, trial.machine);
        trials.push(trial);
        return trial;
      };
      const first = await test();
      if (!first.accepted) continue;
      const repeat = await test();
      if (repeat.accepted && first.original === repeat.original) {
        plan = { index, apply: true };
        break;
      }
    }
    assert(plan, "No repeatable recovery");
    await put(source, "resume", JSON.stringify(plan));
    const applied = await get(source, "result");
    assert(applied.accepted && applied.original === trials.at(-1).original);
    assert(applied.data);
    assert.equal(digest(applied.nonce), paused.commitment);
    assert.equal(applied.port, paused.port);
    return {
      format: "xorath/5-service",
      host,
      trials,
      applied: { ...applied, machine: source.id },
      sources,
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
