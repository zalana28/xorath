# Run PARADOX

## Review without an account

From the repository root, use Node 24.24 or later with Python 3.10 or later. Keep the signed directory unchanged. Write outputs to a different directory.

```sh
node paradox/judge.mjs
node --test paradox/*.test.mjs
node paradox/verify.mjs
python3 paradox/independent.py
```

The first command prints a path to a standalone HTML file. All four commands work offline with the supplied source. The replay shows signed observations. Exporting the JSON in the browser produces a subset for exploration. The authoritative file manifest is in the source package. To compare the original receipt learner, install its locked dependencies separately.

```sh
npm ci --prefix immortal --ignore-scripts --omit=optional
(cd paradox && node compare.mjs) > /tmp/paradox-legacy.json
cmp /tmp/paradox-legacy.json paradox/evidence/b/legacy.json
```

For a compact tour, inspect [the importer](vmfork/example.py), [the Python barrier](vmfork/vmfork.py), [the host controller](vmfork/race.mjs) and [the evidence](evidence/python/eight.json). The [field report](REPORT.md) maps the remaining experiments.

## Fresh Boxd lab

Live tests incur provider charges. Use an authenticated Boxd CLI with permission for three new private TTL machines. The supported operator environment is macOS with Bash, Node, OpenSSL with Ed25519 support and tar. The remote environment tested was x86-64 Boxd Ubuntu 24.04, Docker, Node 24.24, KVM and nested Ubuntu 26.04.1. The installer pins Virtax 0.1.16, etcd 3.6.5 and the tested Ubuntu image digest. A changed upstream Ubuntu image will fail the checksum. Obtain the matching image before retrying.

Use the three names below only if none exists in the account. Do not reuse a machine or network carrying other workloads. Ensure sufficient quota, free storage and outbound access for system packages and container downloads. Capture the original inventory privately. The TTL in this example is a cost backstop. Remove the dedicated lab after checking the results.

```sh
set -eu
umask 077
labdir=$(mktemp -d)
boxd machine list --region all --json > "$labdir/before.json"
python3 - "$labdir/before.json" <<'PY'
import sys,json
assert not any(m['name'] in {'xorath-px8-a','xorath-px8-b','xorath-px8-c'} for m in json.load(open(sys.argv[1])))
PY
for role in a b c; do
  cpu=8
  if [ "$role" = c ]; then cpu=2; fi
  boxd new "xorath-px8-$role" --region fra --vcpu "$cpu" --networks px8private \
    --no-ssh --delete-after 35m --auto-suspend-timeout 0 --auto-hibernate-timeout 0 \
    --json > "$labdir/$role.json"
done
machine_id() { python3 -c 'import sys,json;print(json.load(open(sys.argv[1]))["id"])' "$labdir/$1.json"; }
export PX_A="$(machine_id a)" PX_B="$(machine_id b)" PX_C="$(machine_id c)"
bash paradox/lab/setup.sh --prepare-empty-lab
```

The setup validates IDs, private network, role names and state before provisioning. It requires empty lab paths. Keep the private setup directory printed at startup outside Git. A and B each run one nested Virtax cluster with their own kernel, recorder service, signed-in SDK and loopback registry. The kernel module runs inside the nested lab. The outer A, B and C machines each run an etcd member with peer mTLS. The client interfaces are local to the lab. Access to the etcd loopback endpoint is privileged. There is no multi-tenant authentication layer in this lab.

The scripts use a loopback SSH reverse forward to reach etcd from each inner controller. TCP 31416 inside the nested controller returns to the outer host's loopback 31415, which QEMU forwards to the Virtax ingress port. This makes a new HTTP request traverse the actual Virtax port. The provider side has no public demo endpoint.

## Live judge commands

Run sequentially against the prepared empty lab. Export the same three IDs in the operator shell. The live commands write separate unsigned records under a new directory per run. They never replace signed evidence. The host preparation and live judge commands do not delete a Boxd machine.

```sh
node paradox/judge.mjs --live 1 "$labdir"
node paradox/judge.mjs --vmfork 2 "$labdir"
node paradox/judge.mjs --vmfork 8 "$labdir"
node paradox/judge.mjs --live 8 "$labdir"
node paradox/judge.mjs --live 32 "$labdir"
node paradox/judge.mjs --live 100 "$labdir"
```

Stop scaling on the first failed check. Each Python job has exclusive use of port 31415 and includes an OCI import. In the fresh lab a one-ghost job took 36.632 s after preflight. The eight-way Python controller reported 82.153 s including cleanup. Network speed, registry caching and host load affect these observations. Budget several minutes for setup before any demonstration.

The second lab was provisioned in stages. Its initial setup guard rejected a directory created by the test harness. The quorum health command then returned a false failure on an explicit shell exit. We checked each endpoint, corrected the script and ran the worker stage successfully. We added the 31416 reverse forward and Python files to that running lab before the live Python test. Those steps are now included in the installer. In a third lab we extracted the jury ZIP, ran this installer in a single command on three fresh TTL machines and executed both a one-writer test and a two-branch Python test. The installer took 192 seconds after the three machines were available. The one-writer invocation took 46 seconds including preflight. The two-branch Python command took 97 seconds. Including setup, the two demos finished in 5 minutes 35 seconds. See the [stage timestamps and installer digests](evidence/provenance/packaged.json).

## Other experiments

All commands in this section run on dedicated test hosts only. Names and run directories must be unused. Preserve each run directory and both sides of any cross-host receipt.

- **T1.** On outer C in the private lab directory `/tmp/px`, run `PX_PORT=2379 node disconnect.mjs cuts.json`.
- **T2.** In the same path on outer A and B, run `PX_PORT=2379 node coordinator.mjs a drill 10` and `PX_PORT=2379 node coordinator.mjs b drill 10` concurrently. A terminates its own child coordinator and pauses its own lab etcd process. Never target a shared quorum.
- **T3.** On all three outer hosts run `FORKLINE_LAB=isolated PX_PORT=2379 node partition.mjs a split` concurrently, substituting each role. A and B temporarily isolate private etcd peer traffic on TCP 2380. The script removes its own firewall rules in a finally block. Interrupted hosts may require cleanup. The normal judge flow never invokes this test.
- **T5.** [loss.mjs](loss.mjs) runs in each nested environment from `~/lab/paradox` after `source ../env`. Start B with `node loss.mjs b loss-demo`, then A with `node loss.mjs a loss-demo`. B must refuse the early takeover. Save A's original receipt. The destructive step requires a separately authorized removal of the exact disposable primary and is deliberately outside the judge command. Run this experiment last. C can read the surviving proof at the key `/paradox8/loss-demo-verified`. Preserve both the failed and successful attempts.
- **T6.** On nested B in `~/lab/paradox` with `source ../env`, run `node questions.mjs questions.json`. Then run `for family in cap tier refund; do node trials.mjs "study-$family" "$family" || exit 1; done`. The GGUF digest is checked before inference. Run `node compare.mjs .` there to repeat the v7 comparison.

## Close the lab

Check each nested cluster with `vx machine list`, `vx disk list`, `vx network list`, `vx point list` and `vx port list` using the installed `~/lab/vx` executable. The completed jobs should leave these inventories empty. Archive sanitized results locally. Match each provider ID against the original creation receipt, confirm its name and TTL, and remove only those disposable hosts through Boxd. Compare the final inventory with the saved baseline. Never commit setup directories, client credentials or private keys.
