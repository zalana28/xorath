import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { cluster } from "./infra.mjs";
import { lease } from "./gateway.mjs";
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
  const resume = existsSync(dir + "/interrupted");
  const interrupted = resume ? load("interrupted") : null;
  if (resume) {
    assert.equal(interrupted.to, to.vm.id);
    assert.equal(interrupted.from, from.vm.id);
    assert.equal(interrupted.digest, job.digest);
    assert.equal((await x.c.port.get(job.port)).to.machine, to.vm.id);
  }
  // SQLite serializes controllers even across abrupt process death.
  assert.throws(() => lease(dir + "/controller.lock"), /locked/);
  const decision = await transfer(x, from, to, job.digest, {
    resume,
    checkpoint: (r) => {
      if (job.crash && !resume) {
        save("interrupted", r);
        process.kill(process.pid, "SIGKILL");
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
