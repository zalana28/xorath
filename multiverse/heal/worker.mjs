import { readFileSync, existsSync, writeFileSync, renameSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import {
  incident,
  audit,
  fingerprint,
  invariant,
  durability,
  config,
} from "./incident.mjs";
import { digest } from "./supervisor.mjs";
import assert from "node:assert/strict";
function publish(k, d) {
  writeFileSync(k + ".guest", JSON.stringify(d));
  renameSync(k + ".guest", k);
}
try {
  const { svc, failure } = await incident(".");
  const nonce = randomUUID(),
    initial = fingerprint();
  publish("paused", {
    failure,
    commitment: digest(nonce),
    initial,
    port: svc.port,
    commands: config.commands.map((c) => c.name),
  });
  while (!existsSync("resume")) await wait(75);
  const plan = JSON.parse(readFileSync("resume"));
  assert.equal(fingerprint(), initial);
  assert.deepEqual(await svc.health(), failure);
  const before = performance.now();
  const accepted = await svc.repair([plan.index]);
  const healthy = await svc.health();
  assert.equal(accepted, healthy.ok);
  const original = accepted ? await audit(svc) : null;
  await invariant(svc);
  const data =
    accepted && plan.apply ? await durability(svc, plan.index) : null;
  publish("result", {
    plan,
    nonce,
    initial,
    port: svc.port,
    accepted,
    healthy,
    original,
    data,
    events: svc.events,
    ms: performance.now() - before,
  });
} catch (e) {
  publish("failure", e.stack);
}
setInterval(() => {}, 60000);
