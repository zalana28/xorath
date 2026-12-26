import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  appendFileSync,
  renameSync,
} from "node:fs";
import { connect } from "virtax";
import { exclusive, initial, supervise } from "./broker.mjs";
import { journal } from "./journal.mjs";
import { lab, workload } from "./virtax.mjs";
import { digest } from "./decide.mjs";

const [command, name, count = "8", scenario = "race", mode = "normal"] =
  process.argv.slice(2);
assert(["run", "resume", "check", "close"].includes(command));
assert.match(name, /^[a-z][a-z0-9-]{0,40}$/);
assert(["normal", "crash"].includes(mode));
assert(
  process.env.FORKLINE_LAB === "isolated" &&
    process.env.FORKLINE_ALLOW_VIRTAX === "yes" &&
    process.env.VIRTAX_API_KEY &&
    process.env.VIRTAX_API,
  "dedicated isolated lab required",
);
const dir = "runs/" + name;
const read = (f) => JSON.parse(readFileSync(dir + "/" + f + ".json"));
function save(f, value) {
  const path = dir + "/" + f + ".json";
  writeFileSync(path + ".tmp", JSON.stringify(value) + "\n", {
    mode: 0o600,
    flush: true,
  });
  renameSync(path + ".tmp", path);
}
function log(data) {
  const line = JSON.stringify({ ts: Date.now(), ...data });
  appendFileSync(dir + "/events.jsonl", line + "\n", {
    mode: 0o600,
    flush: true,
  });
  console.log(line);
  const cut =
    {
      captured: "captured",
      restart: "restart",
      prepared: "prepared",
      admission: "admission",
      served: "served",
    }[data.kind] ||
    (data.kind === "effect"
      ? data.op + ":effect"
      : data.kind === "record"
        ? data.phase
        : null);
  if (
    command === "run" &&
    cut &&
    process.env.XR_PAUSE_AT === cut &&
    !existsSync(dir + "/resumed")
  ) {
    writeFileSync(dir + "/paused", cut, { flush: true });
    const latch = new Int32Array(new SharedArrayBuffer(4));
    const end = Date.now() + 30000;
    while (!existsSync(dir + "/resumed")) {
      assert(Date.now() < end, "etcd drill timeout");
      Atomics.wait(latch, 0, 0, 50);
    }
  }
  if (command === "run" && cut && process.env.XR_KILL_AT === cut)
    process.kill(process.pid, "SIGKILL");
}
await exclusive(async () => {
  mkdirSync("runs", { recursive: true, mode: 0o700 });
  if (command === "run") {
    const job = workload(Number(count), scenario);
    assert(!(scenario === "none" && mode === "crash"));
    mkdirSync(dir, { mode: 0o700 });
    save("intent", {
      run: "xr9-" + randomUUID(),
      job,
      mode,
      scenario,
      started: Date.now(),
    });
  }
  const intent = read("intent");
  const { run, job } = intent;
  const db = journal(run);
  const c = await connect();
  try {
    const x = lab(c, run);
    if (command === "close") {
      // Explicit lifecycle operation, never the controller's finally block.
      let { rev, state } = await db.read();
      if (state?.phase === "closed") return;
      const closing = await db.replace(rev, {
        ...state,
        phase: "closing",
        epoch: (state?.epoch || 0) + 1,
      });
      const counts = await x.teardown();
      const closed = await db.replace(closing.rev, {
        ...closing.state,
        phase: "closed",
        counts,
      });
      save("closed", closed);
      log({ kind: "closed", run, counts });
      return;
    }
    if (command === "run") {
      log({ kind: "start", run, scenario, count: job.plans.length, mode });
    }
    if (command !== "check") {
      let { state, rev } = await db.read();
      if (!existsSync(dir + "/cohort.json")) {
        if (command === "resume")
          assert.equal(state?.phase, "captured", "no recoverable Point yet");
        const raw = await x.prepare(
          job,
          log,
          async (seed) => {
            const record = await db.replace("0", {
              phase: "captured",
              epoch: 0,
              seed,
            });
            rev = record.rev;
            save("point", { rev, seed });
          },
          state?.seed,
        );
        save("cohort", raw);
      }
      if (!state || state.phase === "captured") {
        const raw = read("cohort");
        assert.equal(raw.run, run);
        if (state) assert.equal(raw.point, state.seed.point);
        const first = await db.replace(rev, initial(raw));
        log({ kind: "prepared", rev: first.rev });
      }
    }
    const cohort = read("cohort");
    assert.equal(cohort.run, run);
    const effects = x.effects(cohort);
    if (command === "check") {
      const { state, rev } = await db.read();
      assert.equal(state.cohort, digest(cohort));
      assert.equal(state.phase, "serving");
      const result = await effects.verify(state);
      save("independent-request", { rev, result, ts: Date.now() });
      log({ kind: "checked", winner: result.health.machine, rev });
      return;
    }

    const final = await supervise(
      cohort,
      effects,
      log,
      command === "run" && mode === "crash",
    );
    save("journal", final);
    if (final.state.phase === "abstained") {
      log({ kind: "abstained", run, rejected: final.state.decision.rejected });
      assert(
        intent.scenario === "none" || final.state.retired?.length,
        "no valid candidate",
      );
      return;
    }
    const { winner, eligible } = final.state.decision;
    const selected = cohort.branches.find((b) => b.vm === winner.vm);
    // Deliberately reveal the transcript only AFTER the decision and publication.
    const transcript = await x.control(
      winner.vm,
      "replay",
      selected.reply.result.quote,
    );
    save("transcript", transcript);
    log({
      kind: "served",
      winner: winner.vm,
      eligible,
      port: cohort.port.port,
      elapsedMs: Date.now() - intent.started,
    });
    const completed = cohort.branches.filter((b) => !b.failure);
    // The fixture's exact failure and tie counts are checked offline by the judge.
    // Unrelated branch failures cannot turn a serving handoff into an operator error.
    assert.equal(cohort.restart.committed, 0);
    assert.equal(cohort.restart.commitment, cohort.parked.checkpoint.quote);
    for (const b of completed) {
      assert.equal(transcript.digests[b.index], b.reply.receipt);
      assert.notEqual(cohort.restart.digests[b.index], b.reply.receipt);
    }
  } finally {
    await c.close();
  }
});
