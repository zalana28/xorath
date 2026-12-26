// Integration check against a real single-member local etcd, no Virtax credentials.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Broker, exclusive, initial } from "./broker.mjs";
import { journal } from "./journal.mjs";

await exclusive(async () => {
  const cohort = {
    run: "xr9-" + randomUUID(),
    port: { id: "local-check" },
    point: "pnt_local",
  };
  const store = journal(cohort.run);
  const first = await store.replace("0", initial(cohort));
  await assert.rejects(store.replace("0", initial(cohort)), /revision/);
  const b = new Broker(cohort, {}, () => {});
  const epoch = await b.takeover();
  const next = await b.takeover();
  assert.equal(next, epoch + 1);
  for (const op of [
    "choose",
    "publish",
    "route",
    "prune",
    "write",
    "verify",
    "record",
    "close",
  ])
    await assert.rejects(b.request(epoch, { epoch, op }), /FENCED/);
  await assert.rejects(
    b.request(epoch, { epoch: next, op: "publish" }),
    /FENCED/,
  );
  await assert.rejects(
    b.request(next, { epoch: next, op: "publish" }),
    /no effect/,
  );
  await assert.rejects(store.replace(first.rev, initial(cohort)), /revision/);
  const resurrected = new Broker(cohort, {}, () => {});
  assert.equal(await resurrected.takeover(), next + 1);
  cohort.port.id = "changed";
  await assert.rejects(resurrected.takeover(), /cohort changed/);
  console.log(
    "etcd OK: CAS conflict, stale owner, epoch spoof, out of order, restart, changed input",
  );
});
