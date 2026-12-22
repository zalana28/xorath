# XØRATH v5.0 · HTTP service recovery

An HTTP 200 can still contain damaged data. XØRATH checks an application's response contract, tests approved replacements, and switches the original loopback gateway to a healthy process. One command starts an actual monitored service. A separate Virtax lab runs stateful experiments on VM copies before trying the winning repair on the source.

## Try it

From this directory, use Node 24.24.0 or newer and Python 3. No package install is needed for the supervisor, replay or checks.

```sh
node demo.mjs
node verify.mjs
node --test *.test.mjs
node watch.mjs examples/web.json
```

The last command keeps running. The first JSON line gives the loopback port. Open 127.0.0.1 on that port. Two failed content checks prompt a restart of the current Python server and then a switch to the stable directory. Wait for the promoted event and refresh to see "ready". Stop with Ctrl-C.

## Bring your own service

Copy [the web manifest](examples/web.json) next to your application. Set a fixed gateway port if clients need a stable address across supervisor restarts. Here is a minimal contract.

```json
{
  "port": 8100,
  "commands": [
    {"name":"release","argv":["{node}","release.mjs"]},
    {"name":"previous","argv":["{node}","previous.mjs"]}
  ],
  "checks": [{"path":"/health","status":200,"json":{"ok":true}}],
  "after": [{"path":"/readiness","status":200,"text":"ready"}],
  "interval": 500,
  "timeout": 1200,
  "startup": 5000,
  "attempts": 3
}
```

Start with `node watch.mjs /absolute/path/to/service.json`. Use trusted, foreground HTTP/1.1 processes that accept HOST=127.0.0.1 and the assigned PORT, or put the {port} placeholder in argv. The working directory is the manifest directory. Each child receives PATH, HOST and PORT only. The gateway listens on 127.0.0.1. Configure each app to respect that address. Child output is discarded. No shell interprets argv. A HEAD request to / must return HTTP headers before the startup deadline.

Use side-effect-free GET checks with exact text or JSON bodies up to 64 KiB. Choose stable business invariants. Avoid personal data in manifests. The optional after checks also run on the current service. All time settings are milliseconds.

1. Two consecutive failures trigger recovery. Each round tries a clean restart of the active command, then remaining commands in manifest order. At most the configured number of rounds starts per rolling minute.
2. A direct contract check gates a candidate. Three internal canary passes through the same gateway precede switching client traffic. During probation the old process remains available. Three additional checks gate final acceptance. A failed probation restores routing to the previous process, which may itself be unhealthy.
3. The gateway allows in-flight requests up to 15 seconds to finish before terminating an owned child. If no candidate is eligible, it reports exhaustion. It neither rewrites arbitrary application code nor reverses client writes. Approval of which releases are safe to run together belongs to the operator.

The gateway is local developer infrastructure. Use trusted apps with backward-compatible data formats. Candidate processes share the working directory with the incumbent. They must tolerate overlap and must not run destructive migrations at startup. Use an external process manager if the gateway itself needs supervision. There is no public TLS endpoint, multi-host failover, transactional traffic rollback or automatic restoration of external side effects.

## Run the Virtax experiments

Follow the [parent lab prerequisites](../README.md) for the pinned image, guest recorder and private credentials. Install dependencies with npm ci --ignore-scripts from the parent directory. These commands allocate real resources on a dedicated cluster.

```sh
mkdir -p results
node lab.mjs . results/result.json
node lab.mjs inbox results/inbox.json
```

Each fixture creates a disposable source VM, seeds a real service and reproduces an incident. The controller captures a Point while the gateway, app, files and JS state exist. It tests commands in order, each in a new VM, and requires a matching second success. Only then does the original VM try that command, validate state, write again and restart. The controller removes its scoped resources before returning. On interruption check inventory by the printed session. The SDK timeout does not cap billing. This mode deliberately handles lab-created machines. It cannot attach to arbitrary external VMs.

For a custom Virtax fixture provide bundle.json with at most 25 flat UTF-8 files under 750,000 bytes each, including incident.mjs. The adapter exports config, incident(directory), fingerprint(), audit(service), invariant(service) and durability(service,index). See [SQLite](incident.mjs) and [journal recovery](inbox/incident.mjs). Use the same guest-relative imports as these examples. Return stable, nonsecret digests and JSON data. The bundled verifier validates the reference cases specifically.

## Reproduce the signed report

On Linux with NGINX and Node 24.24.0, run the commands below after both VM runs. The NGINX test uses the actual executable in foreground mode and generates temporary configuration. It stops only its own child.

```sh
node nginx-test.mjs /usr/sbin/nginx > results/nginx.json
node demo.mjs > results/sqlite.json
node sign.mjs results /private/path/to/ed25519.pem results/signed
node verify.mjs results/signed/issuer.pem results/signed/report.json
```

Sign with your own Ed25519 private key outside the repository and guests. The default verifier reads the shipped report. Supply a trusted public key file as its first argument to pin a different trust source for that report. The report is signed by the project operator after collection. It is not third-party hardware or identity attestation. See [the validation report](REPORT.md).
