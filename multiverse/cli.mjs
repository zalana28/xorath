#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { open } from "./proof.mjs";
import { hash, rank } from "./models.mjs";
const [cmd, dir = "evidence", a, b, c] = process.argv.slice(2);
try {
  if (cmd === "run")
    await (
      await import("./run.mjs")
    ).experiment(dir, Number(a ?? 100), Number(b ?? 4), Number(c ?? 500));
  else if (cmd === "serve" || cmd === "export")
    await (await import("./view.mjs")).display(cmd, dir, a);
  else if (["verify", "rewind", "change"].includes(cmd)) {
    const p = open(
      readFileSync(dir + "/proof.json"),
      readFileSync(a && cmd === "verify" ? a : dir + "/issuer.pem"),
    );
    if (
      cmd === "verify" &&
      hash(readFileSync(dir + "/repair.mjs", "utf8")) !== p.recovery.code
    )
      throw Error("Repair digest mismatch");
    if (cmd === "change")
      console.log(
        await (
          await import("./counterfactual.mjs")
        ).change(p, dir, Number(a), Number(b), Number(c)),
      );
    else if (cmd === "verify")
      console.log(
        JSON.stringify(
          {
            point: p.host.point,
            branches: p.total,
            elapsed: p.elapsed,
            recovery: p.recovery.machine,
            ranking: rank(p.results),
          },
          null,
          2,
        ),
      );
    else {
      const record = Number(b);
      if (!Number.isInteger(record) || record < 1 || record > 1000)
        throw Error("Record must be 1..1000");
      const r = p.results.find((r) => r.id === Number(a));
      if (!r) throw Error("Unknown branch");
      console.log({
        record,
        branch: r.id,
        stock: r.trace[record - 1][0],
        accepted: r.trace[record - 1][1],
        first: r.first,
      });
    }
  } else
    console.log(
      "multiverse run DIR [branches concurrency checkpoint] | verify DIR [trusted.pem] | rewind DIR branch record | change DIR branch record quantity | export DIR file.html | serve DIR",
    );
} catch (e) {
  console.error(e.stack);
  process.exitCode = 1;
}
