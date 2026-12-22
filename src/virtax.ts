import {
  connect,
  GiB,
  type Client,
  type OciMachine,
  type OciPoint,
} from "virtax";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import {
  commandFor,
  type Context,
  type Platform,
  checkFile,
  SHA,
  hash as SHA256,
} from "./engine.ts";
import assert from "node:assert/strict";
const svc = "xorath-recorder",
  root = "/experiment/";
export function ready() {
  return Boolean(
    /^[a-f0-9]{64}$/.test(process.env.FORKLINE_RUNNER_SHA256 || "") &&
    process.env.VIRTAX_API &&
    process.env.VIRTAX_API_KEY &&
    process.env.VIRTAX_IMAGE?.match(/@sha256:[0-9a-f]{64}$/) &&
    process.env.FORKLINE_ALLOW_VIRTAX === "yes" &&
    [
      process.env.VIRTAX_RUN_CAP_CENTS,
      process.env.VIRTAX_MAX_CENTS_PER_HOUR,
    ].every((n) => Number.isSafeInteger(Number(n)) && Number(n) > 0),
  );
}
export async function reconcile(c: Client, session: string) {
  if (!/^fl-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(session))
    throw Error("Invalid inventory scope");
  const scope = { labels: { forkline: session } };
  const left: string[] = [];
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
export async function validateSchema(c: Client, vm: OciMachine) {
  const schema = Buffer.from(
    await c.machine.fs.read(vm, root + "schema"),
  ).toString();
  assert.equal(schema, "txn-v1/agg-v1", "Incompatible checkpoint schema");
  return schema;
}
export async function oneRetry<T>(
  run: (attempt: number) => Promise<T>,
  notify: Context["notify"],
) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run(attempt);
    } catch (e) {
      if (!(e instanceof Error) || e.name !== "TimeoutError" || attempt >= 2)
        throw e;
      notify("Runner timeout", { attempt, retry: attempt + 1 });
    }
  }
}
export async function usablePoint(c: Client, pt: OciPoint, expires: number) {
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
export function createVirtax({
  dir,
  signal,
  notify,
  session,
}: Context): Platform {
  const name = session ?? "fl-" + randomUUID(),
    labels = { forkline: name };
  if (!/^fl-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(name))
    throw Error("Invalid run scope");
  let token: string;

  const networks = new Map<
    string,
    Awaited<ReturnType<Client["network"]["create"]>>
  >();
  let c: Client | undefined,
    p0: OciPoint,
    p50: OciPoint,
    counter = 0;
  const started = performance.now(),
    expires = Date.now() + 25 * 60 * 1000;
  async function poll(vm: OciMachine, k: string, interval = 150) {
    const deadline = performance.now() + 120000;
    while (!(await c!.machine.fs.exists(vm, root + k))) {
      signal.throwIfAborted();
      if (performance.now() > deadline) throw Error("Guest timeout " + k);
      await wait(interval);
    }
  }
  async function send(vm: OciMachine, k: string, text: string) {
    signal.throwIfAborted();
    const fs = c!.machine.fs;
    await fs.write(vm, root + k + ".tmp", text + "\n");
    await fs.rename(vm, root + k + ".tmp", root + k);
  }
  async function fetchFile(vm: OciMachine, k: string, destination = dir) {
    const buf = Buffer.from(await c!.machine.fs.read(vm, root + k));
    writeFileSync(join(destination, k), buf);
    return buf;
  }
  const recorded = (vm: OciMachine, hook: string, stage: string) =>
    confirmHook(c!, vm, hook, stage, signal, notify);
  async function capture(vm: OciMachine, stage: string) {
    signal.throwIfAborted();
    const t = performance.now();
    const pt = await c!.machine.capture(vm, {
      name: name + "-" + stage,
      labels,
    });
    const point = await c!.waitForReady(pt, { signal });
    assert(!point.doubtful && point.ready);
    await recorded(vm, "before-capture", stage);
    notify("Point ready", {
      stage,
      point: point.id,
      captureMs: performance.now() - t,
    });
    return point;
  }
  async function open(point?: OciPoint) {
    signal.throwIfAborted();
    const t = performance.now(),
      label = name + "-" + ++counter;
    if (point) await usablePoint(c!, point, expires);
    const net = await c!.network.create({ name: label, labels });
    const dev = c!.machine.device.net({
      name: "main",
      network: net,
      egress: [{ action: "deny", to: "0.0.0.0/0" }],
    });
    const shared = { name: label, labels, devices: [dev] };
    let vm: OciMachine;
    if (point) {
      const disk = await c!.disk.copy(point.disks.boot!, {
        name: label,
        labels,
      });
      await c!.waitForReady(disk, { signal });
      vm = await c!.machine.create({
        ...shared,
        from: await c!.image.point(point, { disk, signal }),
      });
    } else {
      const from = await c!.image.oci(process.env.VIRTAX_IMAGE!, {
        name: label,
        labels,
        signal,
      });
      vm = await c!.machine.create({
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
          "while [ ! -f /experiment/ready ]; do sleep 0.05; done; cd /experiment && exec ./runner guest",
        ],
      });
    }
    await c!.machine.until(vm, "running", { signal });
    if (!point) {
      const setup = await c!.machine.exec(
        vm,
        [
          "/bin/sh",
          "-c",
          "mkdir -p /experiment && chown 10001:10001 /experiment",
        ],
        { user: "root" },
      );
      assert.equal(setup.code, 0, "Runner workdir setup failed");
      const binary = readFileSync(
        process.env.FORKLINE_RUNNER || ".runtime/runner",
      );
      const pin = process.env.FORKLINE_RUNNER_SHA256;
      if (!pin || pin !== SHA256(binary))
        throw Error("Unapproved runner digest");
      notify("Runner loaded", { binary: SHA256(binary) });
      await c!.machine.fs.write(vm, root + "runner", binary, { mode: 0o755 });
      checkTransfer(
        Buffer.from(await c!.machine.fs.read(vm, root + "runner")),
        pin,
      );
      await recorded(vm, "init", "boot");
      await send(vm, "ready", "go");
    }
    await poll(vm, point === p50 && point ? "P50" : "P0");
    const schema = await validateSchema(c!, vm);
    const marker = Buffer.from(
      await c!.machine.fs.read(vm, root + "P0"),
    ).toString();
    if (!point) token = marker;
    assert(token && token === marker, "Restore marker mismatch");
    if (point)
      await recorded(
        vm,
        "after-start-from-point",
        point === p50 ? "P50" : "P0",
      );
    if (point && point === p50)
      checkFile(
        Buffer.from(await c!.machine.fs.read(vm, root + "prefix.csv")),
        SHA.prefix,
      );
    const boot = vm.shape.devices.find(
      (d) => d.kind === "block" && d.name === "boot",
    );
    notify(point ? "Fork ready" : "Cold start ready", {
      machine: vm.id,
      from: point?.id,
      disk: boot?.kind === "block" ? boot.disk : undefined,
      network: net.id,
      readyMs: performance.now() - t,
      marker,
      schema,
      partial: point && point === p50 ? SHA.prefix : undefined,
    });
    networks.set(vm.id, net);
    return vm;
  }
  async function retire(vm: OciMachine) {
    await c!.machine.stop(vm, { force: true });
    await c!.machine.until(vm, "stopped", { signal });
    await c!.machine.remove(vm, { disks: "all" });
    const network = networks.get(vm.id);
    assert(network);
    await c!.network.remove(network);
    networks.delete(vm.id);
  }
  return {
    name: "virtax",
    async prepare() {
      if (
        !ready() ||
        Math.ceil(Number(process.env.VIRTAX_MAX_CENTS_PER_HOUR) / 2) >
          Number(process.env.VIRTAX_RUN_CAP_CENTS)
      )
        throw Error(
          "Cluster credentials, pinned image, authorization or 30-minute cost reserve missing",
        );
      assert.equal(
        SHA256(readFileSync(process.env.FORKLINE_RUNNER || ".runtime/runner")),
        process.env.FORKLINE_RUNNER_SHA256,
        "Unapproved runner digest",
      );
      notify("Inventory scope", {
        session: name,
        image: process.env.VIRTAX_IMAGE,
      });
      c = await connect();
      notify("Cluster connected", {
        build: String((await c.cluster.version()).build),
      });
      const service = await c.guestService.get(svc);
      assert(
        service.hooks.includes("before-capture") &&
          service.hooks.includes("after-start-from-point"),
      );
      const src = await open();
      checkFile(await fetchFile(src, "txn.csv"), SHA.input);
      p0 = await capture(src, "P0");
      await retire(src);
    },
    async branches(edit) {
      const source = await open(p0);
      await send(source, "start", "capture");
      await poll(source, "P50");
      await fetchFile(source, "P50");
      checkFile(await fetchFile(source, "prefix.csv"), SHA.prefix);
      p50 = await capture(source, "P50");
      await retire(source);
      for (const id of ["H", "D", "J", "R"]) {
        const vm = await open(p50);
        assert(
          !(await c!.machine.fs.exists(vm, root + "private-" + name)),
          "Fork disk leaked",
        );
        await c!.machine.fs.write(vm, root + "private-" + name, id);
        await send(
          vm,
          "resume",
          id === "J" ? "J " + edit.index + " " + edit.delta : id + " 0 0",
        );
        await poll(vm, id + ".json");
        for (const ext of id === "D" || id === "J"
          ? [".json", ".csv", ".bin"]
          : [".json", ".csv"])
          await fetchFile(vm, id + ext);
        await retire(vm);
      }
    },
    async bench(s, outputDir = dir) {
      const vm = await open(p0);
      const t = performance.now();
      if (process.env.FORKLINE_IO !== "cold") {
        const digest = await c!.machine.exec(
          vm,
          ["/usr/bin/sha256sum", root + "txn.csv"],
          { signal, user: "10001" },
        );
        assert.equal(digest.code, 0, "Input verification failed");
        assert.equal(
          Buffer.from(digest.output).toString().split(" ")[0],
          SHA.input,
        );
      }
      const preflight = performance.now() - t;
      await send(vm, "start", commandFor(s));
      await poll(vm, "bench.json", 20);
      const finished = performance.now();
      assert.equal(
        (await fetchFile(vm, "memory-token", outputDir)).toString(),
        token,
        "Runner memory token changed",
      );
      await fetchFile(vm, "bench.json", outputDir);
      await fetchFile(vm, "bench.csv", outputDir);
      const collected = performance.now();
      await retire(vm);
      notify("Trial retired", {
        machine: vm.id,
        storage: "disk",
        sha256: process.env.FORKLINE_IO !== "cold" ? SHA.input : undefined,
        dispatchMs: finished - t - preflight,
        collectMs: collected - finished,
        retireMs: performance.now() - collected,
      });
      return preflight;
    },
    async close() {
      if (!c) return;
      try {
        for (let i = 0; i < 3; i++) {
          try {
            await reconcile(c, name);
            notify("Inventory empty", {
              session: name,
              elapsedMs: performance.now() - started,
            });
            break;
          } catch (e) {
            if (i === 2) throw e;
            await wait(1000 * (i + 1));
          }
        }
      } finally {
        await c.close();
      }
    },
  };
}
export async function confirmHook(
  c: Client,
  vm: OciMachine,
  hook: string,
  stage: string,
  signal: AbortSignal,
  notify: Context["notify"],
) {
  const channel = c!.machine.service(vm, svc);
  for (let n = 0; n < 8; n++) {
    signal.throwIfAborted();
    const bytes = await channel
      .unary("/forkline.Recorder/Status", new Uint8Array(), { signal })
      .catch(async (e) => {
        if (n === 0)
          console.warn(
            "Guest status pending",
            (await c!.machine.get(vm)).phase,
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

export function checkTransfer(bytes: Buffer, pin: string) {
  assert.equal(SHA256(bytes), pin, "Runner digest mismatch");
}
