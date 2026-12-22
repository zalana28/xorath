import { test } from "node:test";
import assert from "node:assert/strict";
import { authenticate, file, json, lines, verify } from "./verify.mjs";
import { ghost, study, faultChecks } from "./checks.mjs";

test("Released inventory, Node replay and adverse controls are self-consistent", () => {
  const result = verify();
  assert.deepEqual(
    result.restores.map((x) => x.count),
    [1, 8, 32, 100],
  );
  assert.equal(result.ai.probes, 15360);
});

test("Changing one signed byte invalidates the signature", () => {
  const manifest = file("manifest.json");
  const sig = Buffer.from(file("manifest.sig").toString(), "base64");
  manifest[15] ^= 1;
  assert.throws(
    () => authenticate(manifest, sig, file("issuer.pem")),
    /signature/,
  );
});

for (const [label, change] of Object.entries({
  "lost event": (_, e) => e.splice(4, 1),
  "clock reversal": (_, e) => (e[5].elapsed = 1),
  "reused machine": (a) => (a.ghosts[3].vm = a.ghosts[0].vm),
  "reused disk": (a) => (a.ghosts[3].disk = a.ghosts[0].disk),
  "reused network": (a) => (a.ghosts[3].network = a.ghosts[0].network),
  "missing fresh request": (a) => a.ghosts[0].reply.requests.pop(),
  "known ID replay without fencing": (a) =>
    (a.ghosts[0].repeat.reason = "REPLAY"),
  "false acceptance": (a) => (a.ghosts[0].fresh.status = 201),
  "stale memory": (a) => (a.ghosts[0].reply.marker = "wrong origin"),
  "different debit": (a) => a.final.value.debits[0].amount++,
  "duplicate debit": (a) => a.final.value.debits.push(a.posted.receipt),
  "different Point": (a) => (a.point = "pnt_elsewhere"),
})) {
  test("Reject " + label, () => {
    const a = json("a/px-b08/result"),
      b = json("b/px-b08/result"),
      e = lines("a/px-b08/events");
    change(a, e);
    assert.throws(() => ghost(a, b, 8, e, new Set()));
  });
}
test("Reject majority evidence if a client acknowledged during a partition", () => {
  const parts = json("outer/split2-c");
  parts[0].attempts[1] = { time: parts[0].start, status: 201 };
  assert.throws(() =>
    faultChecks(
      json("outer/cuts"),
      json("outer/double2-a"),
      json("outer/double2-b"),
      parts,
    ),
  );
});
for (const [name, change] of Object.entries({
  "silent reference used for selection": (rows) => (rows[9].selected = 0),
  "altered protected count": (rows) => rows[0].trials[2].reply.protectedRows--,
  "different historical credit": (rows) => rows[0].trials[0].reply.rows[0][3]++,
  "missing future probe": (rows) => rows[0].trials[0].reply.outputs.pop(),
}))
  test("Reject " + name, () => {
    const dir = "b/study-tier/",
      f = json(dir + "frozen"),
      rows = f.cases.map((c) => json(dir + c.id));
    change(rows);
    assert.throws(() => study(f, json(dir + "result"), rows, new Set()));
  });
