import { supervise } from "./supervisor.mjs";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
const dir = mkdtempSync(join(tmpdir(), "xorath-nginx-"));
const nginx = resolve(process.argv[2]);
const releases = ["current", "stable"];
for (const name of releases) {
  mkdirSync(join(dir, name));
  writeFileSync(join(dir, name, "version.txt"), "v1");
  writeFileSync(
    join(dir, name + ".conf"),
    `error_log stderr warn;
pid nginx.pid;
events {}
http {
 access_log off;
 client_body_temp_path body;
 proxy_temp_path proxy;
 fastcgi_temp_path fastcgi;
 uwsgi_temp_path uwsgi;
 scgi_temp_path scgi;
 server { root ${dir}/${name}; location / { } listen 127.0.0.1:PORT; }
}`,
  );
}
const config = {
  commands: releases.map((name) => ({
    name,
    argv: ["{node}", "launch.mjs", nginx, name, "{port}"],
  })),
  checks: [{ path: "/version.txt", status: 200, text: "v1" }],
  interval: 150,
};
writeFileSync(
  join(dir, "launch.mjs"),
  `
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
const [binary,name,port]=process.argv.slice(2)
const base=process.cwd()+'/'+port
mkdirSync(base)
writeFileSync(base+'/server.conf',readFileSync(name+'.conf','utf8').replace('PORT',port))
process.execve(binary,[binary,'-p',base+'/', '-e','stderr','-g','daemon off; master_process off;','-c',base+'/server.conf'],process.env)
`,
);
let svc, watching;
const abort = new AbortController();
try {
  svc = await supervise(config, dir);
  const url = "http://127.0.0.1:" + svc.port + "/version.txt";
  const get = async () => {
    const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
    return [res.status, await res.text()];
  };
  assert.deepEqual(await get(), [200, "v1"]);
  watching = svc.watch(abort.signal);
  const results = [];
  for (const action of ["exit", "bad-release"]) {
    const t = performance.now(),
      count = svc.events.length;
    if (action === "exit") svc.terminateOwnedChild();
    else writeFileSync(join(dir, "current", "version.txt"), "v2-incompatible");
    while (
      !svc.events.slice(count).some((e) => e.type === "promoted") &&
      performance.now() - t < 25000
    )
      await wait(40);
    assert(svc.events.slice(count).some((e) => e.type === "promoted"));
    assert.equal(svc.name, action === "exit" ? "current" : "stable");
    assert.deepEqual(await get(), [200, "v1"]);
    results.push({ action, ms: performance.now() - t, release: svc.name });
  }
  console.log(JSON.stringify({ results, events: svc.events }, null, 2));
} finally {
  abort.abort();
  await watching;
  await svc?.close();
  rmSync(dir, { recursive: true, force: true });
}
