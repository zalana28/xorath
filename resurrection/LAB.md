# Repeat RESURRECTION

## Offline

Use a clean checkout with Node 24.24+ and Python 3.10–3.14 on macOS or Linux. Run from the repo root.

```sh
npm run judge:v9
node resurrection/export.mjs /tmp/xorath-v9-new.html
```

The first command checks the shipped archive, recreates the replay in memory and runs the tests. The second writes a new standalone file and refuses to overwrite a file. Open it directly or open [index.html](index.html). The Python check alone is `python3 -B resurrection/verify.py`. Add paths to individual run directories to audit complete new records without checking the shipped signature. New runs are unsigned.

For the optional UI regression, install root dependencies using `npm ci --ignore-scripts`, run `npx playwright install chromium --only-shell`, then `node resurrection/ui.cjs`. Set `XR_WEBKIT` to a compatible Playwright WebKit launcher to add a second engine.

## Automated 9.1 drill

For the 20 randomized failures, start from the repo root. This provisions one new private Boxd host, runs the suite, saves receipts, checks the archive and removes the new host. Billing applies. Read [the prerequisites and failure handling](RECOVERY.md) first.

```sh
bash resurrection/lab/drill.sh --new-private-lab
```

## Live lab

This costs money. Use an authorized Boxd CLI account with permission for one new private machine, an unused private network and an adequate quota. The operator used macOS, Bash, Python 3, OpenSSL and tar. The lab needs KVM, Docker and outbound package downloads. The installer pins Ubuntu 26.04, Virtax 0.1.16 and etcd 3.6.5 by digest or checksum. If an upstream download changes, verify its provenance before changing a pin. The older v8 three-machine quorum is a separate experiment.

Run the following in the repository root in the same shell. Save the ID and operator directory privately. The setup checks the name, provider ID, TTL, vCPU count, SSH setting and empty path. It creates a fresh nested control plane on this one dedicated host. The network restriction on restored guests applies inside Virtax. The outer Boxd machine needs package access.

```sh
set -eu
umask 077
export XR_TMP="$(mktemp -d)"
name="xorath-v9-$(openssl rand -hex 5)"
boxd machine list --region all --json >"$XR_TMP/before.json"
boxd new "$name" --region fra --vcpu 8 --networks "${name}priv" --no-ssh \
  --delete-after 45m --auto-suspend-timeout 0 --auto-hibernate-timeout 0 \
  --json >"$XR_TMP/machine.json"
export XR_ID="$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["id"])' "$XR_TMP/machine.json")"
bash resurrection/lab/provision.sh
bash resurrection/lab/send.sh
```

Use one run at a time. The demo has exclusive use of the ingress port. The initial image download may take over a minute. No automatic teardown happens on controller exit. An example that checks the winner in a different process, saves the evidence and closes just this run follows.

```sh
bash resurrection/lab/live.sh run eight 8 race crash
bash resurrection/lab/live.sh check eight
bash resurrection/lab/collect.sh eight
```

The last command prints a private export directory and checks its transport digest. To inspect the first export before closing, set `RUN_DIR` to the printed directory plus `/eight` and run

```sh
PYTHONPATH=resurrection python3 -B -c 'import os,verify;print(verify.audit(verify.Path(os.environ["RUN_DIR"]),closed=False))'
```

Export `RUN_DIR` in the shell first. After saving and checking the receipts, close that run and collect again for the final inventory.

```sh
bash resurrection/lab/live.sh close eight
bash resurrection/lab/collect.sh eight
```

Run `python3 -B resurrection/verify.py "$RUN_DIR"` with the path to the **second** export. Keep both. Repeat the check, export, close and final export for each optional workload, replacing `eight` with its run name.

| Command after `bash resurrection/lab/live.sh` | Case |
| --- | --- |
| `run chaos 4 chaos crash` | Inject one importer failure, delay a legal implementation and leave two valid answers. |
| `blackout blackout` | A watchdog terminates its own new controller process group after the claim and restarts the broker. |
| `run none 2 none normal` | Two bad answers. Expect abstention. Omit the serving check. |
| `resume NAME` | Start a new operator process against a saved cohort and the same etcd member. |
| `check NAME` | Verify the receipt, port, retry, changed amount and single surviving machine. |
| `close NAME` | Explicitly release this run's port and resources, including its winner. |

The live runner accepts 2–8 candidates. Chaos needs at least four. The lab uses guest control port 18400, service port 18401, ingress 31415 and an SSH reverse forward to 31416. The SDK and etcd stay on the prepared host. Changing the service port, ingress or upstream using `XR_GUEST_PORT`, `XR_PORT` or `XR_UPSTREAM` requires matching forwards. The branch proposal deadline defaults to 30000 ms and can be set with `XR_BRANCH_MS` on the inner runner. The SDK operations have separate timeouts. Do not share the host, change lock ports between controllers or expose etcd to untrusted clients.

## Finish before the TTL

Use the named run directory and label only. If a run failed before the cohort file existed, collect its partial logs, close that run explicitly, then start a new name. Check the inventories in the prepared inner environment.

```sh
boxd machine exec "$XR_ID" --region fra -- bash -lc \
  "cd /tmp/xorath && ./inner 'cd lab;source ./env;for kind in machine disk network point port;do ./vx \$kind list;done'"
boxd machine get "$XR_ID" --region fra --json >"$XR_TMP/final-machine.json"
```

Confirm that the allocation matches the original receipt, that the inventories are empty and that all archives have been exported. Remove only the verified disposable host using the Boxd CLI. Compare `boxd machine list --region all --json` against the baseline. Keep credentials, the operator directory and raw provisioning logs out of Git.
