import { createServer } from "node:http";
const mod = await import("./" + process.argv[2] + ".mjs");
const fn = Object.values(mod)[0];
createServer((req, res) => {
  try {
    const args = JSON.parse(decodeURIComponent(req.url.slice(1)));
    res
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ value: fn(...args) }));
  } catch {
    res.writeHead(400).end();
  }
}).listen(+process.env.PORT, "127.0.0.1");
