import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const path = "resurrection/drills/";
const read = (f) => readFileSync(path + f, "utf8");
const json = (f) => JSON.parse(read(f + ".json"));
const lines = (f) =>
  read(f + ".jsonl")
    .trim()
    .split("\n")
    .map((x) => JSON.parse(x));
const dst = resolve(process.argv[2] || "_site/v9/recovery");
const runs = json("winter/plan").map(({ name }) => {
  const report = json("winter/" + name);
  assert.equal(report.name, name);
  if (!report.ok) return { report };
  const events = lines(name + "/events");
  const branches = json(name + "/cohort").branches;
  const { rev, state } = json(name + "/journal");
  const proof = json(name + "/independent-request").result;
  const retired = events.find((e) => e.kind === "retired");
  const admission = events.find((e) => e.kind === "admission");
  const exit = events.find((e) => e.kind === "exit" && e.signal === "SIGKILL");
  const watch = lines(name + "/watch");
  const wave = json(name + "/intent").job.plans;
  const choice = state.decision.winner.index;
  assert.equal(branches[choice].vm, report.winner);
  const vm = branches.map((b) => ({
    vm: b.vm,
    index: b.index,
    reason: state.decision.rejected.find((r) => r.index === b.index)?.reason,
    strategy: wave[b.index],
    ms: b.ms,
    codes: b.reply?.result.trace.map((t) => t.status),
    hash: b.reply?.receipt,
  }));
  return {
    report,
    vm,
    choice,
    watch,
    exit,
    retired,
    admission,
    rev,
    point: state.point,
    port: proof.port.port,
    proof: [state.write.status, proof.retry.status, proof.conflict.status],
    rows: state.exported.rows.length,
    hash: state.exported.digest,
    records: events
      .filter((e) => e.kind === "record")
      .map((e) => [e.rev, e.phase]),
  };
});
const csv = json("import/result");
const data = {
  runs,
  prefix: csv.parked.checkpoint.records,
  total: csv.parked.checkpoint.total,
  pointMs: csv.captureMs + csv.resumeMs,
  controls: Object.fromEntries(csv.controls.map((r) => [r.mode, r.us / 1000])),
};
mkdirSync(dst, { recursive: true });
const html = readFileSync("jury/recovery/page.html", "utf8")
  .replace("<!--FONT-->", () => readFileSync("immortal/font.css", "utf8"))
  .replace("<!--DATA-->", () =>
    JSON.stringify(data).replaceAll("<", "\\u003c"),
  );
writeFileSync(dst + "/index.html", html);
copyFileSync("immortal/OFL.txt", dst + "/OFL.txt");
