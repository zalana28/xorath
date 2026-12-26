import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { decide, digest } from "./decide.mjs";
import { journal } from "./journal.mjs";

// Local, exclusive broker for this private lab. The listening socket holds an OS
// lock across all reads and provider calls. No RPC is accepted on this socket.
export async function exclusive(task) {
  const lock = createServer((s) => s.destroy());
  lock.listen(Number(process.env.XR_LOCK_PORT || 18581), "127.0.0.1");
  await once(lock, "listening");
  try {
    return await task();
  } finally {
    lock.close();
  }
}
export const cuts = [
  "prepared",
  "chosen",
  "publish:effect",
  "published",
  "route:effect",
  "routed",
  "prune:effect",
  "pruned",
  "write:effect",
  "written",
  "verify:effect",
  "serving",
];
export function initial(cohort) {
  return {
    epoch: 0,
    phase: "prepared",
    cohort: digest(cohort),
    port: cohort.port,
    point: cohort.point,
  };
}
export const transitions = {
  chosen: ["publish", "published"],
  published: ["route", "routed"],
  routed: ["prune", "pruned"],
  pruned: ["write", "written"],
  written: ["verify", "serving"],
};

// Controllers cannot supply resource IDs to the privileged side. Their IPC
// channel is bound to a single generation even if they guess a newer epoch.
export class Broker {
  constructor(cohort, effects, log) {
    this.cohort = cohort;
    this.store = journal(cohort.run);
    this.effects = effects;
    this.log = log;
    this.tail = Promise.resolve();
  }
  serial(operation) {
    const result = this.tail.then(operation);
    this.tail = result.catch(() => {});
    return result;
  }
  takeover() {
    return this.serial(async () => {
      const { rev, state } = await this.store.read();
      assert.equal(
        state.cohort,
        digest(this.cohort),
        "cohort changed since cut",
      );
      assert(!["closing", "closed"].includes(state.phase));
      const epoch = state.epoch + 1;
      const saved = await this.store.replace(rev, { ...state, epoch });
      this.pending = null;
      this.log({ kind: "takeover", epoch, phase: state.phase, rev: saved.rev });
      return epoch;
    });
  }
  async replaceStopped(state, rev) {
    const current = state.decision.winner;
    const proof = await this.effects.stopped(current.vm, state.phase);
    if (!proof) return;
    assert.equal(proof.vm, current.vm);
    assert.equal(proof.phase, "stopped");
    assert(!state.admission, "writer already admitted; refusing stale standby");
    const retired = [...(state.retired || []), proof];
    const decision = decide(
      this.cohort,
      retired.map((r) => r.vm),
    );
    // Forget all effects of the previous owner atomically, including pending route.
    const next = {
      ...initial(this.cohort),
      epoch: state.epoch + 1,
      retired,
      decision,
      phase: decision.winner ? "chosen" : "abstained",
    };
    const saved = await this.store.replace(rev, next);
    this.pending = null;
    this.log({
      kind: "retired",
      proof,
      replacement: decision.winner?.vm ?? null,
      phase: state.phase,
      rev: saved.rev,
      epoch: next.epoch,
    });
    return true;
  }
  request(bound, msg) {
    return this.serial(async () => {
      const { rev, state } = await this.store.read();
      const { epoch, phase } = state;
      const { op } = msg;
      if (epoch !== bound || msg.epoch !== bound) {
        this.log({ kind: "fenced", bound, epoch, op, claimed: msg.epoch });
        throw Error("FENCED");
      }
      assert.equal(state.cohort, digest(this.cohort));
      const save = async (next) => {
        const saved = await this.store.replace(rev, next);
        this.pending = null;
        this.log({ kind: "record", phase: next.phase, epoch, rev: saved.rev });
        return { value: next, cut: next.phase };
      };
      if (op === "inspect") return { value: state, cut: phase };
      if (op === "choose") {
        assert.equal(phase, "prepared");
        const decision = decide(this.cohort);
        assert.deepEqual(decision, msg.decision);
        return save({
          ...state,
          decision,
          phase: decision.winner ? "chosen" : "abstained",
        });
      }
      if (op === "done") {
        assert(["serving", "abstained"].includes(phase));
        return { value: true };
      }
      const [effect, next] = transitions[phase] || [];
      assert(effect, "no effect in this phase");
      assert.deepEqual(
        state.decision,
        decide(
          this.cohort,
          (state.retired || []).map((r) => r.vm),
        ),
      );
      if (op === "record") {
        assert(
          this.pending && this.pending.rev === rev,
          "effect missing or obsolete",
        );
        const update = { ...state, [effect]: this.pending.result, phase: next };
        if (effect === "write") {
          const w = state.decision.winner;
          assert.equal(state.admission, w.vm);
          const base = this.cohort.branches.find((b) => b.vm === w.vm).reply
            .result.rows;
          const rows = [...base, this.pending.result.input];
          assert.equal(digest(rows), this.pending.result.digest);
          update.exported = {
            machine: w.vm,
            receipt: w.receipt,
            rows,
            digest: digest(rows),
          };
        }
        return save(update);
      }
      assert.equal(op, effect);
      assert(!this.pending, "unacknowledged effect");
      if (await this.replaceStopped(state, rev)) return { replaced: true };
      if (op === "write" && !state.admission) {
        // Persist an irreversible fence BEFORE the guest can accept any payment.
        // If the acknowledgement is lost, a retry can only open this same VM.
        const admission = state.decision.winner.vm;
        const admitted = await this.store.replace(rev, { ...state, admission });
        this.log({
          kind: "admission",
          epoch,
          rev: admitted.rev,
          vm: admission,
        });
        return { value: admitted.state, cut: "admission" };
      }
      const result = await this.effects[op](state);
      this.pending = { rev, result };
      this.log({ kind: "effect", op, phase, epoch, rev, result });
      return { value: result, cut: op + ":effect" };
    });
  }
}

export async function supervise(cohort, effects, log, drill = false) {
  const broker = new Broker(cohort, effects, log);
  const single = process.env.XR_CONTROLLER_AT;
  if (single) assert(cuts.includes(single));
  const remaining = new Set(drill ? cuts : single ? [single] : []);
  async function spawn(standby = false) {
    const epoch = await broker.takeover();
    const child = fork(new URL("./controller.mjs", import.meta.url), [], {
      execArgv: [],
      env: { LANG: "C.UTF-8" },
      stdio: ["ignore", "inherit", "inherit", "ipc"],
    });
    let error,
      forced,
      done = false;
    function deliver(payload) {
      if (!child.connected) return;
      child.send(payload, (err) => {
        // A lost reply is recovered from etcd on the next controller.
        if (err && !["EPIPE", "ERR_IPC_CHANNEL_CLOSED"].includes(err.code))
          error = err;
      });
    }
    const ended = once(child, "exit").then(async ([code, signal]) => {
      await broker.tail;
      log({
        kind: "exit",
        epoch,
        pid: child.pid,
        code,
        signal,
        cut: forced || null,
      });
      return { code, signal, forced, error, done };
    });
    child.on("message", async (msg) => {
      try {
        const { value, cut, replaced } = await broker.request(epoch, msg);
        if (replaced) {
          forced = "reselect";
          assert(child.kill("SIGKILL"));
          return;
        }
        if (cut && remaining.delete(cut)) {
          forced = cut;
          assert(child.kill("SIGKILL"));
          return;
        }
        if (msg.op === "done") done = true;
        deliver({ value, admitted: cut === "admission" });
      } catch (e) {
        if (!standby || e.message !== "FENCED") error = e;
        deliver({ error: e.message });
      }
    });
    log({ kind: "controller", epoch, pid: child.pid, standby });
    deliver({ epoch, cohort, standby });
    return { child, ended, epoch };
  }
  // Keep a real former owner alive across a takeover.
  const old = drill ? await spawn(true) : null;
  let retries = 0;
  for (;;) {
    const active = await spawn();
    if (old && retries === 0) {
      old.child.send({ epoch: active.epoch });
      const stale = await old.ended;
      assert.equal(stale.code, 0);
    }
    const status = await active.ended;
    if (status.error) throw status.error;
    if (status.forced) assert.equal(status.signal, "SIGKILL");
    if (status.done && status.code === 0) break;
    assert(++retries <= cuts.length + 3, "controller restart budget exhausted");
  }
  assert.equal(
    remaining.size,
    0,
    "some requested crash windows were never reached",
  );
  return broker.store.read();
}
