#!/usr/bin/env node
import { parseArgs } from "node:util";
import { generateKeyPairSync } from "node:crypto";
import {
  run,
  read,
  write,
  open,
  seal,
  analyze,
  fingerprint,
} from "./engine.mjs";
const usage = `forkline demo [--backend local|virtax] [--key private.pem --out proof.json]
forkline keygen --key private.pem --public issuer.pem
forkline run --input orders.jsonl --baseline a.mjs --candidate b.mjs [--checkpoint 0] [--backend local|virtax] [--key private.pem --out proof.json]
forkline verify|compare|investigate --proof proof.json --public issuer.pem`;
async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (!cmd || cmd === "--help") return console.log(usage);
  const keys =
    cmd === "keygen"
      ? ["key", "public"]
      : ["demo", "run"].includes(cmd)
        ? [
            "backend",
            "out",
            "key",
            ...(cmd === "run"
              ? ["input", "checkpoint", "baseline", "candidate"]
              : []),
          ]
        : ["proof", "public"];
  const { values: v } = parseArgs({
    args,
    options: Object.fromEntries(keys.map((k) => [k, { type: "string" }])),
  });
  const required = (k) => {
    if (!v[k]) throw Error("Missing --" + k);
    return v[k];
  };
  const print = (x) => console.log(JSON.stringify(x, null, 2));
  if (cmd === "keygen") {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    required("public");
    write(required("key"), privateKey.export({ format: "pem", type: "pkcs8" }));
    write(v.public, publicKey.export({ format: "pem", type: "spki" }));
    return print({ issuer: fingerprint(publicKey) });
  }
  if (["verify", "compare", "investigate"].includes(cmd)) {
    const { diff, first, ...report } = open(
      read(required("proof")),
      read(required("public")),
    );
    return print(
      cmd === "compare"
        ? { ...report, diff }
        : cmd === "verify"
          ? report
          : { ...report, first },
    );
  }
  if (!["demo", "run"].includes(cmd)) throw Error(usage);
  if (v.key || v.out) {
    required("key");
    required("out");
  }
  const demo = cmd === "demo";
  const file = (k, name) =>
    read(demo ? new URL("./example/" + name, import.meta.url) : required(k));
  const proof = await run({
    backend: v.backend ?? "local",
    rows: file("input", "orders.jsonl").trim().split(/\r?\n/).map(JSON.parse),
    base: file("baseline", "baseline.mjs"),
    candidate: file("candidate", "candidate.mjs"),
    checkpoint: demo ? 2 : Number(v.checkpoint ?? 0),
  });
  if (v.out) write(v.out, seal(proof, read(v.key)));
  const { diff, ...report } = analyze(proof);
  print({ ...report, signed: Boolean(v.out) });
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
