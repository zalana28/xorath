import { readFileSync, writeFileSync, mkdirSync, renameSync } from "node:fs";
import { generateKeyPairSync } from "node:crypto";
import { performance } from "node:perf_hooks";
import assert from "node:assert/strict";
import { orders, execute, inspect, train, rank, hash } from "./models.mjs";
import { plan, cost, seal, open, sources } from "./proof.mjs";
import { live } from "./live.mjs";
export async function experiment(dir, total, parallel, checkpoint) {
  assert(
    Number.isInteger(total) && total >= 5 && total <= 100 && total % 5 === 0,
    "Use multiples of five up to 100",
  );
  assert(Number.isInteger(parallel) && parallel >= 1 && parallel <= 5);
  assert(Number.isInteger(checkpoint) && checkpoint >= 1 && checkpoint < 777);
  mkdirSync(dir, { mode: 0o700 });
  const started = performance.now();
  const programs = train();
  const incumbent = await import(
    "data:text/javascript," + encodeURIComponent(programs[0])
  );
  const trigger = inspect(
    execute(orders(0), 0, 777, incumbent.accept),
    0,
  ).first;
  assert(trigger && checkpoint < trigger, "No failure beyond checkpoint");
  const p = {
    format: "xorath/5",
    sources: sources(),
    created: new Date().toISOString(),
    trigger,
    total,
    parallel,
    checkpoint,
    results: [],
    active: [],
  };
  const publish = () => {
    p.elapsed = performance.now() - started;
    writeFileSync(dir + "/state.tmp", JSON.stringify(p));
    renameSync(dir + "/state.tmp", dir + "/state.json");
  };
  publish();
  await live({
    checkpoint,
    base: programs[0],
    conduct: async (host, fork) => {
      p.host = host;
      async function run(item) {
        p.active.push(item);
        publish();
        const result = await fork(item, programs[item.agent]);
        assert.equal(item.id, result.id);
        assert.equal(hash(result.nonce), host.paused.commitment);
        const r = {
          ...item,
          ...result,
          ...inspect(result.trace, item.scenario),
          cost: cost(result.wall),
          at: performance.now() - started,
        };
        p.active = p.active.filter((v) => v.id !== item.id);
        return r;
      }
      for (let i = 0; i < total;) {
        const n = Math.min(
          i === 0 ? 1 : i === 1 ? 2 : parallel,
          parallel,
          total - i,
        );
        const wave = await Promise.allSettled(
          Array.from({ length: n }, async (_, j) => {
            const r = await run(plan(i + j));
            p.results.push(r);
            console.error("Finished", r.id, r.machine, r.evidence, r.mismatch);
            publish();
          }),
        );
        const failure = wave.find((v) => v.status === "rejected");
        if (failure) throw failure.reason;
        i += n;
      }
      const leader = rank(p.results)[0];
      assert.equal(leader.misses, 0, "No eligible repair");
      p.champion = leader.i;
      p.recovery = await run({
        id: total + 1,
        scenario: 0,
        agent: p.champion,
        fault: "Control",
      });
      assert.equal(p.recovery.mismatch, 0);
    },
  });
  p.elapsed = performance.now() - started;
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pub = publicKey.export({ type: "spki", format: "pem" });
  const signed = seal(p, privateKey);
  open(signed, pub);
  writeFileSync(dir + "/proof.json", signed);
  writeFileSync(dir + "/issuer.pem", pub);
  writeFileSync(dir + "/repair.mjs", programs[p.champion]);
  publish();
  console.log("Recovery verified", p.champion, p.elapsed);
}
