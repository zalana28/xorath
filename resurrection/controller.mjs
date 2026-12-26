// Restartable workflow. No API keys, SDK, journal handles or infrastructure targets.
import { once } from "node:events";
import { decide } from "./decide.mjs";
import assert from "node:assert/strict";
const [start] = await once(process, "message");
async function command(op, data = {}) {
  process.send({ epoch: start.epoch, op, ...data });
  const [r] = await once(process, "message");
  if (r.error) throw Error(r.error);
  return r;
}
if (start.standby) {
  // A still-living former controller tries every mutation after takeover.
  const [successor] = await once(process, "message");
  for (const op of [
    "choose",
    "publish",
    "route",
    "prune",
    "write",
    "verify",
    "record",
    "close",
  ]) {
    await assert.rejects(command(op), /FENCED/);
  }
  await assert.rejects(
    command("publish", { epoch: successor.epoch }),
    /FENCED/,
  );
} else {
  let state = (await command("inspect")).value;
  if (state.phase === "prepared") {
    const decision = decide(start.cohort);
    state = (await command("choose", { decision })).value;
  }
  // An effect and its acknowledgement are deliberately separate broker calls.
  while (!["serving", "abstained"].includes(state.phase)) {
    const op = {
      chosen: "publish",
      published: "route",
      routed: "prune",
      pruned: "write",
      written: "verify",
    }[state.phase];
    assert(op, "unknown recovery phase");
    const response = await command(op);
    state = response.admitted
      ? response.value
      : (await command("record")).value;
  }
  await command("done");
}
process.disconnect();
