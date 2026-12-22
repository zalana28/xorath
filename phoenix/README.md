# XØRATH 6.0 · PHOENIX

A payment API returns HTTP 200, yet 1,000 customers have been charged the wrong amount. A restart preserves the error. Rolling back the application loses rebate handling. A code fix leaves old charges in place. A database correction leaves the next payment vulnerable.

PHOENIX takes a Virtax Point, evaluates those four remedies and a combined repair on five independent machines, then confirms the winner on one more restore. The winning VM itself receives HTTP traffic. The source is retained long enough to verify its original state after hibernation.

[Boxd measurements](REPORT.md) · [First incident](evidence/a/1.json) · [Model transcript](evidence/a/model/attempts.json) · [Two generated modules and two SQL edits](evidence/a/model/patch.json) · [Stale standby drill](evidence/stale.json)

## Review without a cloud account

Open the standalone report supplied alongside the ZIP. Select an incident, compare **Code only** and **SQL only**, then select **Code + SQL**. Check the ledger before and after, read the generated changes and export that incident as JSON. The report replays recorded evidence offline.

Run the following commands from this directory using Node.js 24.24+ and npm. Local evidence verification and report export do not start VMs or require model weights.

```sh
npm ci --omit=optional --ignore-scripts
npm test
node verify.mjs
node export.mjs ../phoenix-review.html
```

The verifier checks file signatures, reconstructs both incorrect and corrected ledgers for each seed, checks model proposals, detects duplicate machine IDs, checks the branch decision and follows the HTTP responses across handoffs. Use a trusted copy of the issuer PEM as the first argument to verify.mjs for independent pinning. The PEM SHA-256 is `8e3daad91623deee0fd3ab738cc21c812d88f16150df00348449584e3e93adf0`. The operator signed the collected files after testing. This gives integrity under that key. There is no third-party attestation of the infrastructure, clock or inference.

## Run inference separately

The reference lab uses Linux x86-64 and a prebuilt CPU binding. Weights are downloaded only by the explicit model command.

```sh
npm ci --ignore-scripts
mkdir -p runs
node model.mjs runs/coder.gguf
node generate.mjs runs/coder.gguf runs/proposal
```

The controller checks the pinned GGUF digest before loading the model. [The contract](policy.mjs) provides the fee and charge requirements. The developers specify the two affected files, column names, schema, strategy classes and examples. Qwen writes the two return expressions and both SQL right-hand sides. The compiler builds the module wrappers and single-column updates. The model gets feedback on failed checks and has six attempts per expression. No full replacement function or SQL expression is supplied as a candidate. This is specialized repair of a known incident family. It does not discover arbitrary faults across a repository.

## Run the live experiment

Use an isolated disposable Virtax 0.1.16 cluster with nested KVM, private registry and a pinned Node 24 OCI image. Reserve capacity for seven concurrent 1 GiB machines. The reference hosts used six or eight nested CPUs and 20 GiB of RAM. See [lab setup](LAB.md) before running. Only use a private lab with an unused Ingress TCP port 31415 and a loopback path to it. The controller never needs a public HTTP listener.

```sh
node live.mjs runs/coder.gguf runs/first 1 1
node drill.mjs runs/stale.json
```

Use fresh output paths. The first command detects the failed semantic audit and captures a Point before invoking the model. To test a previously generated repair, supply the proposal directory as the first argument. Arguments three and four select incident count and initial seed. To reproduce the measured splits use 12 incidents from seed 1 and eight from seed 13 on separate clusters. Each process generates one repair and reuses the validated result for subsequent identical defects. Results can differ on other runtimes.

The second command runs an independent negative control using the approved example and two VM restores. It intentionally leaves one payment out of the standby. [The transfer function](cutover.mjs) fences the current writer, routes to the staged target, checks its digest, and rolls back on a mismatch. If it cannot establish that the other writer is fenced, it stops. This separate fault drill does not introduce packet loss, process crashes or Byzantine faults.

## How recovery works

1. **Capture.** The application runs a parent HTTP service with a child process that owns a SQLite WAL database. The final 1,000 of 100,000 rows use faulty code. The controller checks the data even on a successful HTTP response, closes the original data listener, then captures the VM. The guest hook checkpoints WAL and records process counters.
2. **Compare.** A fresh network and disk copy accompany every restore. VM egress is denied. The controller sends commands through Virtax guest service unary RPC. The five branches check a marker carried in RAM, process identity, module hashes, 50 new canaries in a rolled-back savepoint, SQL integrity and the complete ordered payment digest. Failed branches are paused. An independent repeat must also qualify.
3. **Replay.** The driver submits 100 batches of 100 inputs to a separate loopback HTTP journal while forks are being evaluated. The journal acknowledges a committed SQLite transaction with HTTP 202. After close and reopen the controller checks the accepted input stream, then replays it onto the winner and standby. The queue runs for a finite interval during the race. It is separate from the application endpoint and does not keep the original endpoint available.
4. **Promote.** Virtax port routing moves traffic to the staged VM. The controller must observe a rejected write and the full expected digest before enabling writes. It exercises one new payment, a duplicate and conflicting reuse on each of two machines. It disables writes before each transfer, catches up missing rows, then returns traffic to the primary. The test uses a single controller and a serialized writer. An external consensus service would be needed for multiple controllers.
5. **Inspect.** The original ledger connection switches to SQLite query-only mode before hibernation. A guest hook restores that restriction after wake. A write must fail and the original row digest must match. The original VM is then removed with the cohort. Only the receipts survive. This is application-level read-only inspection, not an immutable disk image.

This experiment uses synthetic charges, fixed integer arithmetic and known payment IDs. It does not operate a payment network or issue real refunds. A real settlement system would also need external side-effect reconciliation, durable off-host journals, authorization, recovery across coordinator loss and independently reviewed account rules.
