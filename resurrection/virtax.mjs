import assert from "node:assert/strict";
import { randomBytes, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { GiB } from "virtax";
import { digest } from "./decide.mjs";
const image =
  "docker.io/library/node@sha256:94e2ee3f505eff24c7ce2b866a6df9285f9652c42c9beefd1070ec3effc13e1f";
const key = () => randomBytes(32).toString("hex");
const timeout = (ms = 90000) => AbortSignal.timeout(ms);
const elapsed = (start) => Math.round(performance.now() - start);
const guestPort = Number(process.env.XR_GUEST_PORT || 18401);
const ingress = Number(process.env.XR_PORT || 31415);
const upstream = Number(process.env.XR_UPSTREAM || 31416);
const deadline = Number(process.env.XR_BRANCH_MS || 30000);
for (const p of [guestPort, ingress, upstream])
  assert(Number.isInteger(p) && p >= 1024 && p <= 65535);
assert(Number.isInteger(deadline) && deadline > 0 && deadline <= 180000);

export function workload(n, scenario) {
  assert(Number.isInteger(n) && n >= 2 && n <= 8);
  assert(["race", "chaos", "none"].includes(scenario));
  const prefix = Array.from({ length: 64 }, (_, i) => [
    i % 2 ? "bravo" : "café",
    "ref-" + i,
    randomInt(100, 50000),
  ]);
  const plans = [7, 5, 3, 6, 4, 2, 0, 1].slice(0, n);
  if (scenario === "chaos") {
    assert(n >= 4);
    plans[2] = 8;
  }
  if (scenario === "none") plans[0] = 0;
  for (let i = n - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [plans[i], plans[j]] = [plans[j], plans[i]];
  }
  const job = { prefix, plans };
  if (scenario === "chaos")
    Object.assign(job, { fail: plans.indexOf(6), slow: plans.indexOf(8) });
  return job;
}
export function lab(c, run) {
  const labels = { xorath: run },
    scope = { labels };
  const opts = (role) => ({ name: run + "-" + role, labels });
  const target = (machine) => ({ machine, net: "main", port: guestPort });
  const portInfo = (p) => ({
    id: p.id,
    port: p.port,
    machine: p.to?.machine,
    net: p.to?.net,
    guest: p.to?.port,
  });
  async function stop(vm) {
    const m = await c.machine.get(vm);
    if (!["stopped", "hibernated"].includes(m.phase)) {
      await c.machine.stop(m, { force: true });
      await c.machine.until(m, "stopped", { signal: timeout(30000) });
    }
  }
  async function removeLosers(winner) {
    const machines = await c.machine.list(scope);
    if (winner)
      assert(machines.some((m) => m.id === winner && m.phase === "running"));
    const losers = machines.filter((m) => m.id !== winner);
    for (const m of losers) {
      await stop(m);
      await c.machine.remove(m);
    }
    const survivors = (await c.machine.list(scope)).map((m) => m.id);
    assert.deepEqual(survivors, winner ? [winner] : []);
    return { removed: losers.map((m) => m.id), survivors };
  }
  async function teardown() {
    for (let attempt = 1; ; attempt++) {
      try {
        for (const port of await c.port.list(scope)) await c.port.release(port);
        await removeLosers(null);
        for (const type of ["point", "disk", "network"]) {
          for (const r of (await c[type].list(scope)).reverse())
            await c[type].remove(r);
        }
        const counts = {};
        for (const type of ["machine", "port", "point", "disk", "network"]) {
          counts[type] = (await c[type].list(scope)).length;
          assert.equal(counts[type], 0);
        }
        return counts;
      } catch (e) {
        if (attempt >= 5) throw e;
        await sleep(1200);
      }
    }
  }
  async function rpc(vm, op, data = {}, ms = 12000) {
    const channel = c.machine.service(vm, "xorath-recorder");
    const result = await channel.unary(
      "/immortal.Agent/Command",
      Buffer.from(JSON.stringify({ op, ...data })),
      { signal: timeout(ms) },
    );
    return JSON.parse(Buffer.from(result).toString());
  }
  async function phase(vm, goal) {
    const end = performance.now() + deadline;
    let last = "unavailable";
    while (performance.now() < end) {
      try {
        const answer = await rpc(
          vm,
          "ping",
          {},
          Math.max(1, Math.min(2500, Math.ceil(end - performance.now()))),
        );
        last = answer.reply.phase;
        if (last === goal) return answer;
      } catch {
        if ((await c.machine.get(vm)).phase !== "running")
          throw Error("VM stopped before " + goal);
      }
      await sleep(100);
    }
    throw Error("deadline waiting for " + goal + " from " + last);
  }
  async function open(role, base, point, cold = false) {
    const common = opts(role);
    const network = await c.network.create(common);
    const disk = await c.disk.copy(
      point ? point.disks.boot : base.disk,
      common,
    );
    await c.waitForReady(disk, { signal: timeout() });
    const devices = [
      c.machine.device.net({
        name: "main",
        network,
        egress: [{ action: "deny", to: "0.0.0.0/0" }],
      }),
    ];
    const fresh = {
      from: { ...base, disk: disk.id },
      cpus: 1,
      memory: GiB(1),
      services: cold ? [] : [{ service: "xorath-recorder" }],
      workdir: "/tmp",
      user: "10001",
      whenItEnds: "stop",
      env: { XR_GUEST_PORT: String(guestPort) },
      command: ["/bin/sh"],
      args: [
        "-c",
        cold
          ? "exec sleep infinity"
          : "while [ ! -f /experiment/immortal ];do sleep 0.05;done;cd /experiment && exec python3 -Bu workload.py",
      ],
    };
    const mode =
      point && !cold
        ? { from: await c.image.point(point, { disk, signal: timeout() }) }
        : fresh;
    const vm = await c.machine.create({ ...common, devices, ...mode });
    await c.machine.until(vm, "running", { signal: timeout() });
    return { vm: vm.id, network: network.id, disk: disk.id };
  }
  async function control(vm, mode, quote) {
    const r = await c.machine.exec(
      vm,
      ["python3", "-Bu", "workload.py", mode],
      {
        cwd: "/experiment",
        user: "10001",
        signal: timeout(20000),
        ...(quote ? { input: JSON.stringify(quote) } : {}),
      },
    );
    assert.equal(r.code, 0, Buffer.from(r.errors).toString().slice(-450));
    return JSON.parse(Buffer.from(r.output).toString());
  }
  async function http(body) {
    const res = await fetch(
      "http://127.0.0.1:" + upstream + (body ? "/pay" : "/health"),
      {
        method: body ? "POST" : "GET",
        headers: { connection: "close", "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
        signal: timeout(body ? 4000 : 950),
      },
    );
    return { ...(await res.json()), status: res.status };
  }
  async function health(vm) {
    for (let i = 0; i < 80; i++) {
      try {
        const r = await http();
        if (r.status === 200 && r.machine === vm) return r;
      } catch {}
      await sleep(90);
    }
    throw Error("ingress did not reach selected machine");
  }
  async function prepare(job, log) {
    const begin = performance.now();
    const base = await c.image.oci(image, {
      ...opts("base"),
      signal: timeout(240000),
    });
    const origin = await open("origin", base);
    const source = origin.vm;
    const root = async (command) => {
      const res = await c.machine.exec(source, ["/bin/sh", "-ec", command], {
        user: "root",
      });
      assert.equal(res.code, 0, Buffer.from(res.errors).toString());
    };
    await root("mkdir /experiment && chown 10001:10001 /experiment");
    const files = { "job.json": JSON.stringify(job) };
    for (const f of ["workload.py", "vmfork.py"])
      files[f] = readFileSync(new URL(f, import.meta.url), "utf8");
    for (const [f, body] of Object.entries(files)) {
      const path = "/experiment/" + f;
      await c.machine.fs.write(source, path, body, { mode: 0o644 });
      assert.equal(
        Buffer.from(await c.machine.fs.read(source, path)).toString(),
        body,
      );
    }
    await c.machine.fs.write(source, "/experiment/.key", key(), {
      mode: 0o600,
    });
    await root("cd /experiment && chown 10001:10001 .key && mv .key immortal");
    const parked = (await phase(source, "parked")).reply;
    await rpc(source, "source", { machine: source });
    const port = portInfo(
      await c.port.allocate({
        ...scope,
        range: "ports",
        protocol: "tcp",
        port: ingress,
        to: target(source),
      }),
    );
    const before = await health(source);
    log({ kind: "parked", source, port, checkpoint: parked.checkpoint });
    assert.equal((await rpc(source, "drain")).reply.phase, "drained");
    const mark = performance.now();
    const point = await c.waitForReady(
      await c.machine.capture(source, opts("cut")),
      { signal: timeout() },
    );
    assert(
      point.ready && !point.failed && !point.doubtful && point.of === source,
    );
    const captureMs = elapsed(mark);
    await stop(source);
    log({ kind: "captured", point: point.id, captureMs });
    const coldStart = performance.now();
    const cold = await open("disk", base, point, true);
    const restart = await control(cold.vm, "restart");
    const coldMs = elapsed(coldStart);
    await stop(cold.vm);
    log({ kind: "restart", coldMs, committed: restart.committed });
    const branches = [];
    const start = performance.now();
    for (let j = 0; j < job.plans.length; j += 4) {
      const batch = await Promise.all(
        job.plans.slice(j, j + 4).map(async (_, k) => {
          const index = j + k,
            branch = { index, nonce: key() },
            t = performance.now();
          try {
            Object.assign(branch, await open("fork" + index, base, point));
            await rpc(branch.vm, "assign", {
              index,
              machine: branch.vm,
              nonce: branch.nonce,
            });
            const { reply, events } = await phase(branch.vm, "proposed");
            Object.assign(branch, { reply, events });
          } catch (err) {
            branch.failure =
              err.message.startsWith("VM stopped") ||
              err.message.startsWith("deadline")
                ? err.message
                : "branch operation failed";
            console.error("Branch", index, err.message.slice(0, 160));
          }
          branch.ms = elapsed(t);
          log({
            kind: "branch",
            index,
            vm: branch.vm,
            ms: branch.ms,
            failure: branch.failure,
          });
          return branch;
        }),
      );
      branches.push(...batch);
    }
    return {
      run,
      image,
      source,
      origin,
      point: point.id,
      boot: point.disks.boot,
      parked,
      port,
      before,
      prefix: job.prefix,
      branches,
      cold,
      restart,
      captureMs,
      coldMs,
      forkMs: elapsed(start),
      prepareMs: elapsed(begin),
    };
  }
  function effects(cohort) {
    const { port } = cohort;
    async function readPort() {
      const ports = await c.port.list(scope);
      assert.equal(ports.length, 1);
      assert.equal(ports[0].id, port.id);
      const current = portInfo(await c.port.get(port.id));
      assert.equal(current.port, port.port);
      assert.equal(current.guest, guestPort);
      assert.equal(current.net, "main");
      return current;
    }
    async function check(state) {
      const w = state.decision.winner;
      const route = await readPort();
      assert.equal(route.machine, w.vm);
      const h = await health(w.vm);
      assert.equal(h.receipt, w.receipt);
      assert.equal(h.phase, "published");
      return h;
    }
    async function pay(state, amount) {
      const w = state.decision.winner;
      const input = ["café", "fresh-" + run, amount];
      const r = await http(input);
      assert.equal(r.machine, w.vm);
      assert.equal(r.receipt, w.receipt);
      const rows = cohort.branches.find((b) => b.vm === w.vm).reply.result.rows;
      assert.equal(r.rows, rows.length + 1);
      assert.equal(r.digest, digest([...rows, [input[0], input[1], 973]]));
      assert.equal(r.writes, Number(r.status === 201));
      return { input, ...r };
    }
    return {
      async publish({ decision: { winner: w }, epoch }) {
        const p = (
          await rpc(w.vm, "publish", {
            machine: w.vm,
            receipt: w.receipt,
            nonce: w.nonce,
            epoch,
          })
        ).reply;
        assert.equal(p.receipt, w.receipt);
        assert.equal(p.phase, "published");
        assert.equal(p.epoch, epoch);
        assert.equal(p.binds, 1);
        return {
          machine: p.machine,
          receipt: p.receipt,
          binds: p.binds,
          epoch: p.epoch,
        };
      },
      async route(state) {
        const w = state.decision.winner;
        const old = await readPort();
        assert(
          [cohort.source, w.vm].includes(old.machine),
          "unexpected existing target",
        );
        if (old.machine !== w.vm) await c.port.point(port.id, target(w.vm));
        await check(state);
        return { old: old.machine, current: await readPort() };
      },
      async prune(state) {
        await check(state);
        return removeLosers(state.decision.winner.vm);
      },
      async write(state) {
        await check(state);
        const payment = await pay(state, 973);
        assert([201, 200].includes(payment.status));
        return payment;
      },
      async verify(state) {
        const health = await check(state);
        const retry = await pay(state, 973),
          conflict = await pay(state, 974);
        assert.equal(retry.status, 200);
        assert.equal(conflict.status, 409);
        const survivors = (await c.machine.list(scope)).map((m) => m.id);
        assert.deepEqual(survivors, [health.machine]);
        return { health, retry, conflict, survivors, port: await readPort() };
      },
    };
  }
  return { prepare, effects, control, teardown };
}
