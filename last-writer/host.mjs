// Called by the witness via the Boxd CLI and private nested guest transport.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { cluster, scope } from "../immortal/infra.mjs";
import { schema, digest } from "../immortal/policy.mjs";
import { state } from "../immortal/contract.mjs";
import { candidates } from "./plans.mjs";
import {
  policies,
  issue,
  diagnose,
  assess,
  locked,
  challenge,
} from "./judge.mjs";
import { ledger, permitted } from "./fence.mjs";
const [op, encoded] = process.argv.slice(2);
const data = JSON.parse(Buffer.from(encoded, "base64url"));
assert.match(data.run, /^[a-f0-9-]{36}$/);
assert.equal(process.env.FORKLINE_LAB, "isolated");
const dir = "runs/" + data.run,
  path = dir + "/host";
const save = (j) =>
  writeFileSync(path, JSON.stringify(j), { mode: 0o600, flush: true });
async function prepare() {
  const { run, role, terms, sets, seal, slot, from, to, publicKey } = data;
  assert(["primary", "standby"].includes(role));
  const p = policies[terms - 1],
    f = issue(p),
    plans = candidates(sets);
  assert.equal(locked(plans), seal);
  mkdirSync(dir, { mode: 0o700 });
  const session = scope(dir + "/session");
  const provision = await cluster(null, session);
  let x;
  try {
    const base = await provision.c.image.oci(process.env.VIRTAX_IMAGE, {
      name: session + "-image",
      labels: { immortal: session },
      signal: provision.signal,
    });
    x = await cluster(base, session, f.code);
    const { vm } = await x.boot(),
      token = randomUUID();
    const seed = await x.rpc(vm, "seed", {
      machine: vm.id,
      rows: f.records,
      schema,
      token: randomUUID(),
    });
    const broken = (await x.rpc(vm, "diagnose", { probes: [] })).reply;
    const ids = diagnose(broken.records, f.manifest);
    await x.rpc(vm, "fence");
    const point = await x.capture(vm);
    const { vm: writer, disk, network } = await x.open(point);
    const nonce = digest(run + role),
      probes = challenge(p, nonce);
    const { events, reply } = await x.rpc(writer, "trial", {
      ...plans[slot],
      machine: writer.id,
      ids,
      probes,
    });
    assert.equal(reply.machine, writer.id);
    assert.equal(reply.before.digest, state(f.records));
    assert.equal(digest(reply.memory), seed.reply.commitment);
    assert.deepEqual(
      events.map((e) => e.moment),
      ["before-capture", "after-start-from-point"],
    );
    assert.deepEqual(assess(reply, p, probes), []);
    const digest0 = ledger(p, []);
    await x.rpc(writer, "stage", { token, digest: digest0 });
    const port = await x.route(writer);
    assert.equal((await x.ready(writer, token)).mode, "staged");
    const denied = await x.request("/payments", token, {
      machine: writer.id,
      rows: [],
    });
    assert.equal(denied.status, 409);
    if (role === "primary")
      await x.rpc(writer, "activate", { digest: digest0 });
    const audit = await x.request("/audit", token);
    assert.equal(audit.mode, role === "primary" ? "active" : "staged");
    assert.equal(audit.machine, writer.id);
    assert.equal(audit.digest, digest0);
    save({
      run,
      role,
      terms,
      publicKey,
      from,
      to,
      session,
      vm: writer.id,
      token,
      port: port.id,
    });
    return {
      role,
      point: point.id,
      source: vm.id,
      machine: writer.id,
      network,
      disk,
      seal,
      slot,
      commitment: seed.reply.commitment,
      events,
      reply,
      denied: denied.status,
      port,
      audit,
    };
  } catch (e) {
    await provision.clear();
    throw e;
  } finally {
    if (x) await x.c.close();
    await provision.c.close();
  }
}
async function command() {
  const j = JSON.parse(readFileSync(path));
  assert.equal(j.run, data.run);
  const p = policies[j.terms - 1];
  const x = await cluster(null, j.session, null, j.port);
  try {
    if (op === "clean") return { empty: await x.clear() };
    const vm = await x.c.machine.get(j.vm);
    assert.equal((await x.c.port.get(j.port)).to.machine, j.vm);
    const audit = async () => {
      const a = await x.request("/audit", j.token);
      assert.equal(a.machine, j.vm);
      assert.equal(a.integrity, "ok");
      return a;
    };
    const before = await audit();
    const write = (rows) =>
      x.request("/payments", j.token, { machine: j.vm, rows });
    if (
      op === "promote" &&
      (before.mode !== "staged" || !permitted(j, data.ticket))
    ) {
      return { refused: true, before };
    }
    const { rows } = data;
    const want = ledger(p, rows);
    const offset = before.count - 170000;
    assert(offset >= 0 && offset <= rows.length);
    assert.equal(before.digest, ledger(p, rows.slice(0, offset)));
    let inserted;
    if (op === "mirror" || op === "promote") {
      assert.equal(j.role, "standby");
      assert.equal(before.mode, "staged");
      if (op === "promote") {
        assert.equal(data.ticket.digest, want);
        assert.equal(data.ticket.limit, rows.length);
      }
      // Replay the whole prefix. Previously mirrored IDs must be no-ops.
      inserted = (await x.rpc(vm, "replay", { rows })).reply.inserted;
      assert.equal(inserted, rows.length - offset);
      assert.equal((await audit()).digest, want);
      if (op === "promote") await x.rpc(vm, "activate", { digest: want });
    } else {
      assert.equal(op, "write");
      assert.equal(before.mode, "active");
      const ack = await write(rows.slice(offset));
      assert.equal(ack.machine, j.vm);
      inserted = ack.inserted;
    }
    const after = await audit();
    assert.equal(after.count, 170000 + rows.length);
    assert.equal(after.digest, want);
    assert.equal(inserted, rows.length - offset);
    const proof = { before, after, inserted };
    if (after.mode === "active") {
      const duplicate = await write(rows);
      assert.equal(duplicate.inserted, 0);
      const [k, a, r] = rows[0];
      const conflict = await write([[k, a + 1, r]]);
      assert.equal(conflict.status, 409);
      const reads = [];
      for (const id of new Set([
        170001,
        170000 + rows.length,
        Math.min(170041, 170000 + rows.length),
      ])) {
        const receipt = await x.request("/payments/" + id, j.token);
        assert.equal(receipt.status, 200);
        assert.equal(receipt.machine, j.vm);
        reads.push(receipt.row);
      }
      assert.equal((await audit()).digest, want);
      Object.assign(proof, {
        duplicate: duplicate.inserted,
        conflict: conflict.status,
        reads,
      });
    }
    return proof;
  } finally {
    await x.c.close();
  }
}
console.log(
  "RECEIPT " +
    JSON.stringify(op === "prepare" ? await prepare() : await command()),
);
