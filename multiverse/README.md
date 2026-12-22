# XØRATH 5.0 · The Multiverse Engine

**Autonomous repair preview** — [Generate a source patch with a local coding model](auto/README.md) and [review the multi-host results](auto/REPORT.md).

**Service recovery preview** — [Run a supervised HTTP service](heal/README.md) or [inspect the two service recovery experiments](heal/REPORT.md). The signed 100-branch inventory experiment remains independently reproducible.

**One live inventory process. One Virtax Point. 100 independent VM branches.**

At order 777, a warehouse has exactly one unit left. The incumbent refuses to ship it. Which replacement policy can recover the order while keeping the remaining ledger correct?

Open the supplied Observatory HTML directly. Choose B001, inspect order 777 and try a quantity of two. Then choose **Show repair**. Switch the restock selector to explore different recorded futures from the same initial memory. **Replay run** reveals results in completion order at an accelerated pace.

## Check it offline

Run these commands in `multiverse/` with Node 24.24.0. Offline verification needs no packages or credentials.

```sh
node cli.mjs verify evidence
node cli.mjs rewind evidence 1 776
node cli.mjs change evidence 1 777 1
node cli.mjs change evidence 1 777 2
node cli.mjs export evidence my-observatory.html
npm test
```

The first command checks the issuer signature, source digests, policy digests, VM and disk identities, recorder events, prefix and memory commitments, costs, scores, selected policy and fresh recovery trace. The test suite also regenerates every observed branch trace locally and challenges the verifier with modified records. The verifier depends on the exact guest and controller source files, including line endings.

For independent key pinning, supply a trusted public key as the last argument to `verify`. The lab public key file has SHA-256 `1cbd1653ba9ed9add2229c91f47b0b38fd26f5d4ff8062a2505e5e600434e684`. A bundled key alone cannot establish the identity of the publisher. Ed25519 authenticates the JSON payload. The run-specific private key was generated in the controller process. The operator, host and clock have no external attestation. HTML is a derived visualization, verified at export time. Re-run the CLI to check the original evidence.

## Seven capabilities

1. **Multiverse execution.** A UID 10001 Node process consumes 500 orders and pauses. A guest service confirms capture. The source stops. Restores receive separate copied boot disks and networks with IPv4 egress denied. The in-memory secret matches a hash recorded before capture. The scheduler starts with one restore, then two, then waves of up to four. It removes completed VMs before subsequent waves.
2. **Automatic repair.** An oracle detects an incorrect boundary decision. The controller fits four small policies to nine labeled synthetic margins, generates executable accept functions and validates them in restored guests. A clean repeat of the winner on another VM is required before issuing a signed repair. [The selected module](evidence/repair.mjs) applies to this inventory contract. No production deployment occurs.
3. **Time travel.** Rewind reads exact recorded state. Change loads the stock value immediately before the chosen order, swaps in the verified repair and reruns the suffix locally with a new quantity. Quantities must be positive whole numbers. Restock is represented by a negative input, so editing a restock replaces it with a purchase. A new live run can choose a different capture boundary. Deleted Points cannot be reopened.
4. **Agent competition.** A decision stump, perceptron, nearest neighbor and Gaussian naive Bayes compete against a fixed faulty control. These are supervised algorithms specialized for one decision. They use no external model APIs. Every strategy gets identical conditions within each of 20 scenarios. Zero wrong records is mandatory. Tie-breaks use average CPU time, guest time, resident memory, estimated cost and strategy index in order.
5. **Chaos experiments.** The worker journals stock, performs a bounded fault probe, reloads stock and runs the policy. Probes touch 32 MiB, hit a child file size limit, attempt a refused loopback connection, query a closed SQLite database, terminate a dedicated child or reject a corrupted replica. These exercise the same journal recovery path. They do not simulate full host exhaustion, sustained outages or recovery of an entire failed database. Each scenario uses one condition including a clean control, so the experiment cannot isolate the causal cost of a fault across demand patterns.
6. **Proof of execution.** Each restored guest returns a 1,000-record trace, memory marker, policy digest and resource observations. The controller signs the combined proof after cleanup. [Evidence](evidence/proof.json) includes per-record stock and acceptance, even for the 20 divergent branches.
7. **Observatory.** Live mode polls the provisional state file, then verifies the completed proof. Offline mode embeds all recorded traces, local simulation functions and fonts. The agent table shows per-branch means except for totals of wrong records and matched branches.

## Repeat on a dedicated Virtax lab

Use Virtax 0.1.16, KVM, the supplied Node image and a cluster with the xorath-recorder service. From the repository root, build its service directory with `docker build --target recorder --output type=local,dest=svc .`. Package the resulting service directory at /service in the guest service image. Register the digest and command /service/launch with before-capture and after-start-from-point hooks. Set VIRTAX_API and VIRTAX_API_KEY privately. The controller requires machine, disk, Point and network lifecycle permissions. Run in an isolated disposable cluster.

```sh
cd multiverse
npm ci --ignore-scripts
export FORKLINE_ALLOW_VIRTAX=yes
export VIRTAX_IMAGE=docker.io/library/node@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
mkdir -p runs
node cli.mjs run runs/first 100 4 500
```

Create the parent directory `runs` first with `mkdir -p runs`. Choose a fresh run path. The arguments are branch count (5–100 in multiples of five), concurrency (1–5) and shared prefix (1–776). In a second terminal after the run starts, use `node cli.mjs serve runs/first` and visit http://127.0.0.1:5175. A disconnected feed is provisional. Only a complete signed proof establishes success. The host and cleanup can incur charges. The 30-minute SDK signal is not a billing cap. If interrupted, inspect the printed session label and reconcile remaining objects manually.

For the bundled run, the source and 101 restores consumed distinct machine identities. The observed peak scheduling limit was four. This is a single-host demonstration. See [the validation report](REPORT.md) for measurements and limitations.
