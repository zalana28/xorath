import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { cluster } from "./infra.mjs";
import { lease } from "./gateway.mjs";
import { discover, confirmActive } from "./discovery.mjs";
import { transfer } from "./cutover.mjs";
import assert from "node:assert/strict";
const dir = process.argv[2],
  unlock = lease(dir + "/controller.lock");
const load = (name) => JSON.parse(readFileSync(dir + "/" + name));
function save(file, data) {
  writeFileSync(dir + "/pending", JSON.stringify(data), {
    mode: 0o600,
    flush: true,
  });
  renameSync(dir + "/pending", dir + "/" + file);
}
const job = load("job");
const x = await cluster(null, job.session, null, job.port);
try {
  const ref = async (t) => ({
    vm: await x.c.machine.get(t.id),
    token: t.token,
  });
  const from = await ref(job.from),
    to = await ref(job.to);
  const actual = await discover(x, job, from, to);
  if (process.send)
    await new Promise((resolve, reject) =>
      process.send(actual, (e) => (e ? reject(e) : resolve())),
    );
  const resume = actual.action !== "start";
  // This file is evidence only. Recovery depends on the observed route and both writers.
  const interrupted = existsSync(dir + "/interrupted")
    ? load("interrupted")
    : null;
  assert.throws(() => lease(dir + "/controller.lock"), /locked/);
  function interrupt(phase) {
    if (process.argv[3] === phase) process.kill(process.pid, "SIGKILL");
  }
  const decision =
    actual.action === "confirm-active"
      ? await confirmActive(x, job, from, to)
      : await transfer(x, from, to, job.digest, {
          resume,
          interrupt,
          checkpoint: (r) => {
            if (process.argv[3] === "network-audit") {
              save("interrupted", r);
              interrupt("network-audit");
            }
          },
        });
  save("decision", {
    decision,
    interrupted,
    resume,
    secondWriterBlocked: true,
  });
} finally {
  await x.c.close();
  unlock();
}
