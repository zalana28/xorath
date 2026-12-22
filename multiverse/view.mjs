import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import { open } from "./proof.mjs";
import { rank, labels, oracle, train, orders, execute } from "./models.mjs";
const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
function snapshot(dir, requireProof = false) {
  const signed =
    existsSync(dir + "/proof.json") && existsSync(dir + "/issuer.pem");
  if (requireProof && !signed) throw Error("Signed run required");
  const p = signed
    ? open(readFileSync(dir + "/proof.json"), readFileSync(dir + "/issuer.pem"))
    : JSON.parse(readFileSync(dir + "/state.json"));
  return {
    ...p,
    host: { point: p.host?.point },
    labels,
    reference: Array.from({ length: p.total / 5 }, (_, i) => oracle(i)),
    signed,
  };
}
export function display(cmd, dir, file) {
  const render = (p) =>
    read("index.html")
      .replace("/*FONT*/", () => read("font.css"))
      .replace("/*STATE*/", () => JSON.stringify(p).replaceAll("<", "\\u003c"))
      .replace("/*RANK*/", () => [rank, orders, execute].join("\n"))
      .replace(
        "/*POLICIES*/",
        () =>
          "[" +
          train()
            .map((text) => text.slice(7))
            .join(",") +
          "]",
      );
  if (cmd === "export") {
    writeFileSync(file ?? "observatory.html", render(snapshot(dir, true)), {
      flag: "wx",
    });
    return;
  }
  const server = createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (!["/", "/state"].includes(req.url)) {
      res.writeHead(404).end();
      return;
    }
    try {
      const p = snapshot(dir);
      const data = req.url === "/state";
      res.setHeader(
        "Content-Type",
        data ? "application/json" : "text/html; charset=utf-8",
      );
      res.end(data ? JSON.stringify(p) : render(p));
    } catch (e) {
      res.writeHead(503).end("Waiting for a readable run or valid proof");
    }
  });
  server.listen(Number(file ?? 5175), "127.0.0.1", () =>
    console.log("http://127.0.0.1:" + server.address().port),
  );
  return server;
}
