import { spawnSync } from "node:child_process";
import { createServer, connect } from "node:net";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
export async function inject(fault, stock) {
  const record = JSON.stringify({ stock });
  writeFileSync("journal", record);
  let evidence = "clean",
    pressure;
  switch (fault) {
    case "Memory":
      pressure = Buffer.alloc(32 * 1024 * 1024, 7);
      evidence = "touched " + pressure.length;
      break;
    case "Disk limit": {
      const r = spawnSync("/bin/sh", [
        "-c",
        "ulimit -f 1 && exec dd if=/dev/zero of=quota bs=4096 count=1",
      ]);
      assert(
        r.signal === "SIGXFSZ" || /File too large/i.test(String(r.stderr)),
        "write limit did not fire",
      );
      assert(readFileSync("quota").length < 4096);
      evidence = "file size limit";
      break;
    }
    case "Disconnect": {
      const server = createServer();
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const port = server.address().port;
      await new Promise((resolve) => server.close(resolve));
      const socket = connect(port, "127.0.0.1");
      const [err] = await once(socket, "error");
      assert.equal(err.code, "ECONNREFUSED");
      evidence = err.code;
      break;
    }
    case "Database": {
      const { DatabaseSync } = await import("node:sqlite");
      const db = new DatabaseSync(":memory:");
      db.exec(
        "CREATE TABLE inventory(stock INTEGER); INSERT INTO inventory VALUES (" +
          stock +
          ")",
      );
      db.close();
      assert.throws(
        () => db.prepare("SELECT stock FROM inventory").get(),
        /not open|closed/i,
      );
      evidence = "closed sqlite connection";
      break;
    }
    case "Crash": {
      const r = spawnSync("/bin/sh", ["-c", "kill -KILL $$"]);
      assert.equal(r.signal, "SIGKILL");
      evidence = r.signal;
      break;
    }
    case "Corruption":
      writeFileSync("replica", record + "!");
      assert.notEqual(readFileSync("replica", "utf8"), record);
      evidence = "replica rejected";
      break;
    case "Control":
      break;
    default:
      throw Error("Unknown fault");
  }
  return {
    stock: JSON.parse(readFileSync("journal")).stock,
    evidence,
    pressure,
  };
}
