import assert from "node:assert/strict";
import { randomBytes, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { GiB } from "virtax";
import { digest } from "./decide.mjs";
const image =
  "docker.io/library/node@sha256:94e2ee3f505eff24c7ce2b866a6df9285f9652c42c9beefd1070ec3effc13e1f";
export const baseImage = image;
export const cacheScope = { labels: { xorathImage: "xr91-pinned" } };
const key = () => randomBytes(32).toString("hex");
const timeout = (ms = 90000) => AbortSignal.timeout(ms);
const elapsed = (start) => Math.round(performance.now() - start);
const guestPort = Number(process.env.XR_GUEST_PORT || 18401);
const ingress = Number(process.env.XR_PORT || 31415);
const upstream = Number(process.env.XR_UPSTREAM || 31416);
const deadline = Number(process.env.XR_BRANCH_MS || 30000);
const cpus = Number(process.env.XR_CPUS || 1);
const memory = Number(process.env.XR_GIB || 1);
assert(Number.isInteger(cpus) && cpus >= 1 && cpus <= 8);
assert(Number.isInteger(memory) && memory >= 1 && memory <= 16);
for (const p of [guestPort, ingress, upstream])
  assert(Number.isInteger(p) && p >= 1024 && p <= 65535);
assert(Number.isInteger(deadline) && deadline > 0 && deadline <= 3600000);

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
export function lab(c, run, experiment = "payments") {
  assert(["payments", "csv"].includes(experiment));
  const csv = experiment === "csv";
  const program = csv ? "import_job.py" : "workload.py";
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
  async function removeLosers(winner, reserve = null) {
    const machines = await c.machine.list(scope);
    if (winner)
      assert(machines.some((m) => m.id === winner && m.phase === "running"));
    const keep = machines
      .filter(
        (m) => m.id === winner || (m.id === reserve && m.phase === "running"),
      )
      .map((m) => m.id)
      .sort();
    const losers = machines.filter((m) => !keep.includes(m.id));
    for (const m of losers) {
      await stop(m);
      await c.machine.remove(m);
    }
    const survivors = (await c.machine.list(scope)).map((m) => m.id);
    assert.deepEqual(survivors.sort(), keep);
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
      cpus,
      memory: GiB(memory),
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
          : "while [ ! -f /experiment/immortal ];do sleep 0.05;done;cd /experiment && exec python3 -Bu " +
            program,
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
  async function capture(job, log, persist) {
    const begin = performance.now();
    const bases = (await c.disk.list(cacheScope)).filter(
      (d) => d.ready && d.name === "xr91-image",
    );
    assert(bases.length <= 1);
    const base = bases.length
      ? await c.image.oci(bases[0])
      : await c.image.oci(image, {
          ...opts("base"),
          signal: timeout(240000),
        });
    assert.equal(base.reference, image);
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
    for (const f of [program, "vmfork.py"])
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
    const port = csv
      ? null
      : portInfo(
          await c.port.allocate({
            ...scope,
            range: "ports",
            protocol: "tcp",
            port: ingress,
            to: target(source),
          }),
        );
    const before = csv ? null : await health(source);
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
    const seed = {
      run,
      origin,
      source,
      base,
      point: point.id,
      boot: point.disks.boot,
      port,
      parked,
      before,
      captureMs,
      startedMs: elapsed(begin),
      jobHash: digest(job),
    };
    await persist(seed);
    log({ kind: "captured", point: point.id, captureMs });
    return seed;
  }
  async function prepare(job, log, persist, previous) {
    const seed = previous || (await capture(job, log, persist));
    const { origin, source, base, port, parked, before, captureMs } = seed;
    assert.equal(seed.run, run);
    assert.equal(seed.jobHash, digest(job));
    const point = await c.point.get(seed.point);
    assert(
      point.ready &&
        !point.failed &&
        !point.doubtful &&
        point.of === source &&
        point.disks.boot === seed.boot,
    );
    assert((await c.point.list(scope)).some((p) => p.id === point.id));
    assert((await c.machine.list(scope)).some((m) => m.id === source));
    await stop(source);
    if (previous) {
      // Owned, incomplete branches only. Never reclaim a routed or foreign VM.
      assert.equal((await c.port.get(port.id)).to.machine, source);
      const discarded = [];
      for (const type of ["machine", "disk", "network"]) {
        for (const r of await c[type].list(scope)) {
          if (
            !["disk", ...job.plans.map((_, i) => "fork" + i)].some(
              (role) => r.name === run + "-" + role,
            )
          )
            continue;
          assert(
            ![
              source,
              base.disk,
              origin.network,
              origin.disk,
              seed.boot,
            ].includes(r.id),
          );
          if (type === "machine") await stop(r.id);
          await c[type].remove(r);
          discarded.push(r.id);
        }
      }
      log({ kind: "rebuilt", point: point.id, discarded });
    }
    const begin = performance.now();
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
      prepareMs: seed.startedMs + elapsed(begin),
    };
  }
  function effects(cohort) {
    const { port } = cohort;
    let injected = false;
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
      async stopped(vm, phase) {
        const machines = await c.machine.list(scope);
        const target = machines.find((m) => m.id === vm);
        assert(target, "unconfirmed winner identity");
        if (process.env.XR_STOP_AT === phase && !injected) {
          injected = true;
          await stop(vm);
        }
        const machine = await c.machine.get(vm);
        if (machine.phase === "running") return null;
        assert.equal(
          machine.phase,
          "stopped",
          "unconfirmed stop; refusing replacement",
        );
        return { vm, phase: machine.phase, at: Date.now() };
      },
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
          [
            cohort.source,
            w.vm,
            ...(state.retired || []).map((r) => r.vm),
          ].includes(old.machine),
          "unexpected existing target",
        );
        if (old.machine !== w.vm) await c.port.point(port.id, target(w.vm));
        await check(state);
        return { old: old.machine, current: await readPort() };
      },
      async prune(state) {
        await check(state);
        const reserve = cohort.branches.find(
          (b) => b.index === state.decision.eligible[1],
        )?.vm;
        const info = await removeLosers(state.decision.winner.vm, reserve);
        return {
          ...info,
          reserve: info.survivors.includes(reserve) ? reserve : null,
        };
      },
      async write(state) {
        await check(state);
        const w = state.decision.winner;
        assert.equal(state.admission, w.vm);
        const { reply } = await rpc(w.vm, "admit", {
          machine: w.vm,
          receipt: w.receipt,
          nonce: w.nonce,
          epoch: state.epoch,
        });
        assert.equal(reply.writable, true);
        const payment = await pay(state, 973);
        assert([201, 200].includes(payment.status));
        return payment;
      },
      async verify(state) {
        const health = await check(state);
        assert.equal(state.exported.machine, health.machine);
        assert.equal(state.exported.digest, state.write.digest);
        assert.equal(digest(state.exported.rows), state.write.digest);
        if (state.phase === "written") await removeLosers(health.machine);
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
  async function benchmark(log) {
    assert(csv);
    const seed = await capture({ plans: [262144, 131072] }, log, () => {});
    const point = await c.point.get(seed.point);
    const start = performance.now();
    await stop(seed.source);
    const branch = await open("repair", seed.base, point);
    const patch = { index: 0, limit: 262144 };
    await c.machine.fs.write(
      branch.vm,
      "/experiment/repair.json",
      JSON.stringify(patch),
      { mode: 0o644 },
    );
    await rpc(branch.vm, "assign", {
      index: 0,
      machine: branch.vm,
      nonce: key(),
    });
    const { reply, events } = await phase(branch.vm, "proposed");
    assert.equal(reply.phase, "proposed");
    assert.equal(reply.pid, seed.parked.pid);
    assert.equal(reply.result.worker, seed.parked.checkpoint.worker);
    assert.equal(digest(reply.marker), seed.parked.commitment);
    assert.equal(digest(reply.result), reply.receipt);
    const resumeMs = elapsed(start);
    const controls = [];
    for (const mode of [
      "reference",
      "restart",
      "replay",
      "checkpoint",
      "fork",
    ]) {
      const response = await c.machine.exec(
        branch.vm,
        ["python3", "-B", program, mode],
        {
          cwd: "/experiment",
          user: "10001",
          signal: timeout(deadline),
        },
      );
      assert.equal(
        response.code,
        0,
        Buffer.from(response.errors).toString().slice(-300),
      );
      const report = JSON.parse(Buffer.from(response.output).toString());
      assert.deepEqual(report.output, reply.result.output);
      controls.push(report);
    }
    return {
      run,
      image,
      point: seed.point,
      source: seed.source,
      parked: seed.parked,
      branch,
      patch,
      reply,
      events,
      resumeMs,
      captureMs: seed.captureMs,
      controls,
      cpus,
      memory,
    };
  }
  return { prepare, effects, control, teardown, benchmark };
}
