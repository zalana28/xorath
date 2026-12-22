# Reproduce The Last Writer

## Offline

Keep `immortal/` and `last-writer/` side by side. Use Node 24.24 or newer and npm. The release ZIP contains both. Run from its root.

```sh
cd immortal
npm ci --omit=optional --ignore-scripts
npm test
npm run verify
cd ../last-writer
node --test *.test.mjs
node verify.mjs
node export.mjs ../last-writer.html
```

Use an unused output path outside the signed directories. Open the resulting HTML offline. It embeds the measurements, trial results and probe counts. In a full repository checkout install the root Playwright dependency and Chromium for `node browser.cjs ../last-writer.html`. The offline suite checks receipts and signatures. It does not allocate VMs.

## Fresh Boxd runs

This is an operator-run integration experiment. Use only disposable private machines with nested KVM. Provision two authorized hosts using the [original lab guide](../immortal/LAB.md) through the private Ingress configuration. Match the service and guest versions. Preserve the reverse SSH tunnel and use separate scopes per machine. The lab controller uses loopback only. All stored invoices and HTTP receipts are synthetic.

On each nested guest, place the two source directories at `~/lab/immortal` and `~/lab/last-writer`. Commands below run in **immortal**, with matching version 0.1.16 and the lab environment loaded. Protect all credentials outside both trees. Install full dependencies only where model inference runs.

```sh
cd ~/lab/immortal
export IMMORTAL_PORT=31415 IMMORTAL_UPSTREAM=31416
npm ci --ignore-scripts
mkdir -p runs
node model.mjs runs/coder.gguf
# First cluster
node ../last-writer/race.mjs runs/batch 1 3 5
# On the second cluster, instead use the following
# node ../last-writer/race.mjs runs/batch 2 4 6
node ../last-writer/retry.mjs runs/retry runs/batch
```

Run the next command once on a free cluster. It randomly selects three new block sizes, records them before generation, and tests four proposals for each policy. Each invocation needs a new output directory. A run with no unique fit stops before promotion.

```sh
node ../last-writer/race.mjs runs/future prospective
```

For the recorded runs the first machines expired after their evidence was copied out. Two replacement clusters ran the second experiment using the original batch receipts. The surviving cluster ran prospective validation. No Point moved between clusters. For the follow-up, supply a directory of the matching prior race files as the last argument.

## Destructive host-loss drill

Use a separate trusted witness computer with Node, the authenticated Boxd CLI and the two source directories. The witness stays alive and retains the SQLite queue. Two named private Boxd hosts in Frankfurt each need a nested Virtax cluster. The transport expects `/tmp/xorath/inner` on each outer host to run the supplied command through key-authenticated SSH to its own nested guest on loopback port 2231. Check the host key before use. On each nested node, `~/lab/env` must export the lab flags, Virtax environment, pinned image and Node path. Do not share this file. A running example of the wrapper body is below. Use a key and known-hosts file owned by the lab operator.

```sh
#!/bin/sh
cd /tmp/xorath || exit 1
exec ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=known -i innerkey -p 2231 ubuntu@127.0.0.1 "$@"
```

Only use `xorath-imm-sun` as the disposable primary and `xorath-imm-moon` as the disposable standby. Never reuse a personal or production host. Both must have fresh IDs. Copy out any benchmark receipts first. The witness checks IDs, names, region, private visibility, active state and matching ledgers. Run the preparation from last-writer after setting WRITER_PRIMARY and WRITER_STANDBY to the respective Boxd machine UUIDs.

```sh
export FORKLINE_LAB=isolated
mkdir -p runs
node witness.mjs prepare runs/hand-off evidence/moon/race-2-*.json
```

Create the local `runs` parent directory before preparation. The named hand-off subdirectory must not exist yet. The next command **permanently removes the primary Boxd machine including its disk**. It requires the exact primary ID again. Only run this on the designated disposable lab after both premature promotions were refused.

```sh
node witness.mjs loss runs/hand-off "--destroy=$WRITER_PRIMARY"
```

Inspect receipt.json, the journal and final readbacks. The following command removes the scoped Virtax resources on the surviving lab.

```sh
node witness.mjs clean runs/hand-off
```

Check that all five inventory lists are empty using vx as in the original guide. Decommission only the dedicated standby. Keep private.pem, environment files and the journal outside all published artifacts. If removal is uncertain, leave the standby staged and investigate the provider inventory. An operator must reconcile an interrupted witness. The experiment offers no automatic recovery from losing that computer.
