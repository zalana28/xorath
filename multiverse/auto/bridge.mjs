import { spawn } from "node:child_process";
import assert from "node:assert/strict";
const [lab, worker, port] = process.argv.slice(2);
assert(
  [lab, worker].every((s) => /^[a-zA-Z0-9][.a-zA-Z0-9-]+$/.test(s)) &&
    /^\d+$/.test(port),
);
function link(host, role, p) {
  const args = [
    "-T",
    "-o",
    "BatchMode=yes",
    "-o",
    "StrictHostKeyChecking=yes",
    "-o",
    "ServerAliveInterval=5",
    "-o",
    "ServerAliveCountMax=2",
  ];
  if (process.env.XORATH_KNOWN_HOSTS)
    args.push("-o", "UserKnownHostsFile=" + process.env.XORATH_KNOWN_HOSTS);
  return spawn(
    "ssh",
    [...args, host, "node ~/xorath/tunnel.mjs " + role + " " + p],
    { stdio: ["pipe", "pipe", "inherit"] },
  );
}
const a = link(lab, "front", port),
  b = link(worker, "backend", "18640");
const close = () => {
  for (const c of [a, b])
    if (c.exitCode === null && !c.killed) c.kill("SIGTERM");
};
for (const c of [a, b]) {
  c.on("exit", close);
  c.stdin.on("error", close);
}
process.on("SIGINT", close);
process.on("SIGTERM", close);
a.stdout.pipe(b.stdin);
b.stdout.pipe(a.stdin);
