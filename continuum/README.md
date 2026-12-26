# Running CONTINUUM

Start at the repository or extracted kit root. The local audit is independent of any cloud account. The live experiments below create billable, disposable machines.

## Verify the receipts offline

Use Python 3.10+ and Node.js 22+ with Bash. No package installation, credentials, network connection or VM is needed for these commands.

```bash
bash scripts/judge-v10.sh
python3 -B continuum/audit.py --run xloss10
python3 -B continuum/audit.py --run xdrill11
python3 -B continuum/audit.py --run xack
python3 -B continuum/audit.py --run xfence1
python3 -B continuum/audit.py --run xmigrate2
```

The Python reader derives each of the eight prices from the recorded actions and the privately supplied discounts. It checks the original session and blocker graph, socket identifiers, per-branch inventory, rival, writer XID, rank counts, HTTP transcript, conditional journal revisions, identifiers of stopped and replacement VMs, and cleanup inventories. The migration check independently recalculates 20,000 expected prices for each conversion strategy. The JavaScript tests replay the shipping selectors and regenerate the seeded schedule. Mutation tests damage copies of the measurements in memory and require the reader to reject them.

`--json` emits the full machine-readable report. File digests detect changes relative to the inventory included here. These observations and their hashes are operator-collected evidence. There is no independent cloud attestation.

## Reproduce on private Boxd machines

The recorded environment used the Boxd CLI authenticated locally, Python 3.14, OpenSSL with Ed25519, OpenSSH, tar, a private network in the FRA region, 8 vCPUs per outer machine, x86-64 nested KVM and a guest running Node.js 24. Each input image needs download access during installation. The PostgreSQL experiment guests have egress denied. No public application endpoint is opened. Keep the operator directory outside the checkout. It contains temporary private keys and account metadata.

The commands in each block belong to one operator shell. Use a fresh directory for every new fleet. The scripts create their own machines and verify ownership against the initial inventory, role, network, timer and recorded identity. An existing Boxd host cannot be supplied as a target. Check quota and rates in your own account before starting. Charges vary by region, machine and duration.

### Try the migration and checkout on three machines

This example creates a dedicated cluster with a 40-minute expiry. The final command that closes the cluster verifies the saved evidence and empty inventories before removing the machines. Every name must be unique inside the lab.

```bash
set -eu
umask 077
export COPYFILE_DISABLE=1
export XR_FLEET="$(mktemp -d)/continuum"
python3 -B continuum/lab/cluster.py 40
python3 -B continuum/lab/scenario.py xmigrate migration
python3 -B continuum/lab/scenario.py xmigrate2 migration-replay
python3 -B continuum/lab/scenario.py xcheckout checkout
python3 -B continuum/lab/close.py xmigrate xmigrate2 xcheckout
python3 -B continuum/lab/export.py "$XR_FLEET" "$XR_FLEET/public" xmigrate xmigrate2 xcheckout
```

The migration changes integer cents to `numeric(12,2)`. The last of 20,000 prices is uncommitted at capture. Three branches try different conversions. The original writer must finish on each copy, the row set must remain intact and every amount must agree with its source. The public effect is approval of one tested migration. Target databases outside the disposable guests are never modified.

The same scenario runner accepts these cases. Pass their run names to `close.py` as well if adding them to a fleet.

| Argument | What happens |
| --- | --- |
| `before`, `after` | A's own test journal member is paused while its broker stays live. B and C retain a majority. After the member resumes, A tries its outstanding write before or after B's commit. |
| `drill` | Exercise five controller interruptions, two broker interruptions, a missing branch and a missing winner on one request. |
| `ambiguous`, `impossible` | Two matching prices or no matching price. Expect a durable refusal. |
| `drift` | The quoted amount changes after verification. A new broker must refuse it. |
| `slow` | Hold the first running branch for 52 seconds before inspecting its original session. |

### Reproduce one full host loss

This block requires three **new** Boxd machines. It removes the test fleet's A machine while the original VM is still assigned to it. The operator first copies and verifies the witness checkpoint. The broker and guests have no access to the operator's Boxd credentials.

```bash
set -eu
umask 077
export COPYFILE_DISABLE=1
export XR_FLEET="$(mktemp -d)/continuum"
python3 -B continuum/lab/cluster.py 35
python3 -B continuum/lab/loss.py xloss10 62110 safe triple
python3 -B continuum/lab/close.py xloss10
python3 -B continuum/lab/export.py "$XR_FLEET" "$XR_FLEET/public" xloss10
```

The other boundary arguments are `source` before a durable Point, `committed` after commit but before the HTTP response, and `ack` after the customer receives success. Each full removal consumes its own fresh fleet. The exact seed, offer fixture, slot ordering and timeline of each measured case are in [the records](evidence/records/).

### Reproduce two trials from the process and VM campaign

This separate block creates one isolated machine. It uses the original single-worker lab installer. The image cache contains only a pristine PostgreSQL distribution. Each case runs a separate initdb and creates its own Point. The batch runner has a time guard and stops on an incomplete trial. The measured 100-case campaign used eight separate machines in parallel, with half-open index ranges `[0,13)`, `[13,26)`, `[26,39)`, `[39,52)`, `[52,64)`, `[64,76)`, `[76,88)`, and `[88,100)`.

```bash
set -eu
umask 077
export COPYFILE_DISABLE=1
export XR_FLEET="$(mktemp -d)/continuum"
python3 -B continuum/lab/fleet.py new 45 c
python3 -B continuum/lab/single.py
python3 -B continuum/lab/send.py c
python3 -B continuum/lab/batch.py 0 2 2 20261226
python3 -B continuum/lab/fleet.py in c 'source ./env; cd xr; node continuum/src/cache.mjs clear'
python3 -B continuum/lab/close.py xq20261226n000 xq20261226n001
python3 -B continuum/lab/export.py "$XR_FLEET" "$XR_FLEET/public" xq20261226n000 xq20261226n001
```

### If an operation stops

Check remaining time with `python3 -B continuum/lab/fleet.py check c`. Use `python3 -B continuum/lab/collect.py RUN_NAME interrupted` to copy the current evidence from C into a separate directory. Inspect the last event before deciding whether the run can resume. The recovery entry point is [resume.mjs](src/resume.mjs). It reads the saved plan and the journal. A manually restarted experiment must remain visible as such. The included measured campaigns exclude manual recoveries. Preserve the archives before the expiry timer, which is independent of the operator process.

## How the engine works

A Node.js broker listens on loopback and accepts a single immutable request ID. The HTTP observer is outside that broker. The buyer uses the original request after a transport loss. The controller starts on demand. Each scheduled controller interruption needs a fresh dispatch, which the [combined run](evidence/records/xdrill11.json) checks against the observed process ID. A timeout has its own recorded outcome and cannot be interpreted as a refusal. The broker owns one journal revision and an owner generation. The isolated controller proposes the next step using the phase and public observations. The broker checks the proposal and is the sole author of the state transition.

```text
requested -> captured -> safe -> partial* -> collected -> chosen -> checked -> done
```

The safe record binds the source identity, immutable disk, Point, target pin, original SQL state and paused source. The broker verifies placement on every newly opened VM. Older unjournaled copies are retired, completed slots are preserved, and missing slots run again. At most three guests begin their work concurrently. A replacement winner must reproduce the selected observation before publication.

The broker compares the existing key revision in one etcd transaction to publish a receipt and consume the last unit. A duplicate receives the stored receipt. A different buyer or price for that request receives HTTP 409. An invalid choice produces HTTP 422. A generation that has lost ownership cannot publish. The single authoritative record is scoped to one synthetic request. External payment providers, multi-key stock control and atomic writes to unrelated systems are outside this experiment.

## Reuse the four hooks

[Checkout](src/checkout.mjs) and [migration](src/migration.mjs) share the [recovery engine](src/engine.mjs), [journal adapter](src/journal.mjs), [controller](src/controller.mjs) and [observer](src/watch.mjs). The [example runner](src/examples.mjs) is a complete calling program.

| Hook | Contract |
| --- | --- |
| `prepare(ctx, epoch, job)` | Initialize a guest, establish the unfinished work, sync durable configuration and return `{vm, cut}`. |
| `branch(ctx, vm, cut, action, ready)` | Verify the observed cut, call `ready()`, then apply the candidate action in the private guest and return JSON facts. |
| `validate(cut, intent, observations)` | Pure selection on facts in slot order. Return `{ok, pick, reason}`. A missing or ambiguous answer has a null pick. |
| `publish(ctx, vm, intent)` | Read the selected guest again and return evidence with `writer: vm.id`. The broker alone commits the external record. |

Recipes are trusted, locally installed modules. This release allows only two named modules. To add a third, include its module in the broker's explicit allowlist and construct a job with fixed actions and a JSON intent carrying a reference and expected integer cents. The harness currently assumes one effect per key and one financial amount. Arguments supplied by the HTTP buyer cannot choose executable code, SQL or a target machine.

## Provenance and limitations

See [the engineering plan](PLANS.md), [the captured development outcomes](evidence/development.json), [the cross-worker feasibility probe](evidence/gate/point.jsonl) and the [inventory of hashes](evidence/manifest.json). Historical source files that differ from the final tree are stored as text under [runtime](evidence/runtime/). The version used for a run is recorded in its fleet or individual source inventory. During the campaign the early-loss path was tightened to refuse immediately before trying to retire an unreachable VM. The acknowledged-response control and more precise drill process IDs were added separately.

The protocol protects one order while a journal majority survives. C is the storage and witness dependency. The application uses guest-local Unix sockets. A client reconnects via HTTP. The 52-second test holds a real open transaction using a local FIFO with a bounded timeout. This controlled pause is part of the fixture. The delay test does not model unbounded production workloads or arbitrary communication failures. A disk-only restart tests PostgreSQL crash recovery, which correctly discards unfinished work. It does not test every available checkpoint or application recovery technology.
