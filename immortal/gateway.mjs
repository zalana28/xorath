import { DatabaseSync } from "node:sqlite";

import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { input, BASE, ms } from "./contract.mjs";
export function lease(file) {
  const db = new DatabaseSync(file);
  try {
    db.exec("BEGIN EXCLUSIVE");
  } catch (e) {
    db.close();
    throw e;
  }
  return () => db.close();
}
export { journal } from "./storage.mjs";
import { listen } from "./edge.mjs";
import { readFileSync } from "node:fs";
export async function gateway(file, seed, port = 0, edgeKey) {
  const external = edgeKey ? JSON.parse(readFileSync(edgeKey)) : null;
  const auth = external?.user ?? randomUUID();
  const local = external ? null : await listen(file, port, auth);
  const endpoint = "http://127.0.0.1:" + (local?.port ?? port) + "/payments";
  const accepted = [],
    reads = [];
  const headers = { authorization: "Bearer " + auth };
  async function lookup(id, stage) {
    const response = await fetch(endpoint + "/" + id, {
      headers,
      signal: AbortSignal.timeout(10000),
    });
    const data = await response.json();
    const record = { id, stage, status: response.status, ...data };
    reads.push(record);
    return record;
  }
  const rowsNow = () => (local ? local.rows() : accepted.slice());
  async function post(row) {
    const r = await fetch(endpoint, {
      method: "POST",
      body: JSON.stringify(row),
      headers: { authorization: "Bearer " + auth },
      signal: AbortSignal.timeout(5000),
    });
    return [r.status, Number(await r.text())];
  }
  const start = performance.now(),
    samples = [];
  let phase = "before",
    on = true,
    count = 0;
  const traffic = (async () => {
    while (on) {
      const t = performance.now(),
        row = input(BASE + ++count, seed),
        stage = phase;
      try {
        const [status, inserted] = await post(row);
        samples.push([stage, ms(start), ms(t), status, inserted]);
        if (inserted) accepted.push(row);
        if (external && count % 8 === 1) await lookup(row[0], stage);
      } catch {
        samples.push([stage, ms(start), ms(t), 0, 0]);
      }
      if (on) await wait(105);
    }
  })();
  return {
    endpoint,
    set: (p) => {
      phase = p;
    },
    rows: rowsNow,
    reads,
    flush: external
      ? async (target, offset, limit) => {
          const response = await fetch(new URL("/flush", endpoint), {
            method: "POST",
            headers: { authorization: "Bearer " + external.admin },
            body: JSON.stringify({
              machine: target.vm.id,
              token: target.token,
              offset,
              limit,
            }),
            signal: AbortSignal.timeout(10000),
          });
          assert.equal(response.status, 200);
          const ack = await response.json();
          const proof = await lookup(BASE + limit, "drain");
          assert.equal(proof.status, 200);
          assert.equal(proof.machine, target.vm.id);
          return ack;
        }
      : null,
    async finish() {
      on = false;
      await traffic;
      const rows = rowsNow();
      const duplicate = await post(rows[0]),
        conflict = await post([rows[0][0], rows[0][1] + 1, rows[0][2]]);
      assert.deepEqual(duplicate, [202, 0]);
      assert.equal(conflict[0], 409);
      assert.equal(rows.length, count);
      assert(samples.every((s) => s[3] === 202 && s[4] === 1));
      return { endpoint, samples, accepted: count, duplicate, conflict };
    },
    async close() {
      on = false;
      await traffic;
      if (local) await local.close();
    },
  };
}
