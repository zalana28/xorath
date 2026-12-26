const { createServer } = require("node:http");
const { readFileSync } = require("node:fs");
const { once } = require("node:events");
const { resolve } = require("node:path");

exports.serve = async function serve(target, checkout = false, continuum = false) {
  // The browser can seek only when the static host supports byte ranges.
  const files = new Map(
    [
      ["/", ["index.html", "text/html"]],
      ["/font.css", ["font.css", "text/css"]],
      ...["postgres", ...(checkout ? ["checkout"] : []), ...(continuum ? ["continuum"] : [])].flatMap((dir) => [
        ["/" + dir + "/watch/", [dir + "/watch/index.html", "text/html"]],
        ["/" + dir + "/en.vtt", [dir + "/en.vtt", "text/vtt"]],
        ["/" + dir + "/poster.jpg", [dir + "/poster.jpg", "image/jpeg"]],
        ["/" + dir + "/demo.mp4", [dir + "/demo.mp4", "video/mp4"]],
        ["/" + dir + "/demo.webm", [dir + "/demo.webm", "video/webm"]],
      ]),
      ...(checkout
        ? [["/postgres/", ["postgres/index.html", "text/html"]]]
        : []),
    ].map(([path, [file, type]]) => [
      path,
      { type, data: readFileSync(resolve(target, file)) },
    ]),
  );
  const server = createServer((req, res) => {
    const file = files.get(req.url);
    if (!file)
      return res.writeHead(req.url === "/favicon.ico" ? 204 : 404).end();
    const { type, data } = file;
    const size = data.length;
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
    const first = range ? Number(range[1]) : 0;
    const last = Math.min(Number(range?.[2] || size - 1), size - 1);
    if (first > last)
      return res.writeHead(416, { "Content-Range": "bytes */" + size }).end();
    if (range)
      res.setHeader(
        "Content-Range",
        "bytes " + first + "-" + last + "/" + size,
      );
    res
      .writeHead(range ? 206 : 200, {
        "Content-Type": type,
        "Accept-Ranges": "bytes",
        "Content-Length": last - first + 1,
      })
      .end(data.subarray(first, last + 1));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    server,
    base: new URL("http://127.0.0.1:" + server.address().port + "/"),
  };
};
