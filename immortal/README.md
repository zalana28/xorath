# XØRATH 7.0 · IMMORTAL

An HTTP 200 can hide an incorrect invoice. What happens if the process responsible for repairing it dies just after changing the route?

[Watch one run](immortal.mp4) · [Measured results](REPORT.md) · [Reproduce on Virtax](LAB.md) · [First receipt](evidence/a/1.json) · [Refuse-all drill](evidence/d/drill.json)

## Try the four-crash experiment

Open the replay and choose **Explore four controller crashes**. Step through five successive processes. The first dies before any checkpoint exists. The fourth dies immediately after activation. The fifth reads the actual Virtax route and writer states and verifies the result without activating twice.

[Read the two supplemental runs](REPORT.md#supplemental-experiment--four-deaths-in-one-handoff) · [Inspect the model input from the live guest](evidence/stress/outside/observed.json) · [Examine all five process decisions](evidence/stress/outside/incident.json)

The 30-run benchmark uses a fixed proposal pool. The separate stress experiment generates fresh proposals from the faulty VM. It also exercises a gateway running outside the nested cluster with a single address for submission and status reads.

## Inspect in one minute

Open the standalone HTML in a browser. Select **01 / Rounding drift** and compare **Code only** with **Qwen B**. Both fix future probes. Only the second also recovers existing invoices. Enter **169001** to inspect a protected older price among affected IDs. Select **12 / Code regression** to see a different winner and no data writes. The offline page replays evidence and can export any incident. Replay timing is illustrative. Each displayed latency is measured.

To build the page locally on Node.js 24.24+ with npm, run these commands from this directory.

```sh
npm ci --omit=optional --ignore-scripts
npm test
node verify.mjs
node export.mjs ../immortal-review.html
```

No model, cloud credentials, PostgreSQL or Redis are needed for these checks. The exporter verifies the operator signature before rendering. Verify the original directory separately from any exported HTML or downloaded JSON. The issuer public key SHA-256 is `8e3daad91623deee0fd3ab738cc21c812d88f16150df00348449584e3e93adf0`. Pin that value through a trusted channel. An operator signature protects integrity under this key. It cannot establish that a third party witnessed execution.

## How recovery works

| Capability | Implementation and evidence |
| --- | --- |
| 1. Chaos console | [console.mjs](console.mjs) starts a real, bounded run from six incident profiles. Chromium exercised it in [Lab D](evidence/d/browser.json). |
| 2. Durable ingress | [gateway.mjs](gateway.mjs) exposes one loopback POST endpoint throughout each experiment. SQLite WAL with synchronous FULL commits before HTTP 202. Duplicate requests are idempotent and conflicting payloads return 409. |
| 3. Diagnosis | [contract.mjs](contract.mjs) compares observed invoices against the independently retained release ledger, detects module hash changes and checks 64 new payments. Guest logs preserve import and probe samples. |
| 4. Competing patches | [generate.mjs](generate.mjs) obtains four pairs of JS and SQL expressions from local Qwen. [policy.mjs](policy.mjs) restricts syntax and prepares SQL without executing it. Arithmetic is first tested inside forks. [View actual proposals](evidence/a/model/patch.json). |
| 5. Scoped repair | A transaction populates a temporary table of diagnosed IDs. The compiler owns the WHERE clause. Each column changes only if its value differs. A fixed legacy tariff and interleaved exceptions are protected by the ordered ledger comparison. |
| 6. Promotion | [live.mjs](live.mjs) uses [transfer](cutover.mjs) for the initial promotion, stale refusal, injected failure and handoff. Verify the target before demoting the current writer. Check the sealed watermark again, route through Virtax, require staged writes to fail, audit over HTTP and only then activate. |
| 7. Kill the healer | [controller.mjs](controller.mjs) holds an exclusive SQLite lock. After the route moves it persists the decision context and kills its own process in selected trials. A new process reacquires the lock and verifies route, identities, stage and digest. [Separate crash drill](drill.mjs) proves orphan cleanup. |
| 8. Forensics | The original service is fenced, its database reopened read-only with permissions 0400 and query-only enabled, then hibernated and woken. A write must fail. All 1,000 recent original invoices remain available in each signed receipt. |
| 9. Guest measurements | The worker supplies CPU time, RSS, file descriptor count and Linux I/O counters at lifecycle boundaries and after each trial. The live console streams completed-trial samples. These are process snapshots, not host or continuous peak measurements. |
| 10. Counterfactual report | [audit.mjs](audit.mjs) derives refusal reasons and reruns election. [verify.mjs](verify.mjs) aggregates nearest-rank latencies. The report includes resource use, timings, replay outcomes and measurement boundaries. |

## What is autonomous?

The developer supplies a schema, trusted invoice history, an arithmetic contract and synthetic workload. Four model generations use a representative broken two-module release and different sampling instructions. Each lab reuses its generated pool for all ten seeds in that batch. Every fork restarts the workload, exercises future transactions and returns observations to the external verifier. Model proposals are never evaluated for correctness on the host before live selection. A code-only strategy, a SQL-only strategy and a restart compete alongside all four joint proposals. Among eligible branches, fewer cell writes wins, then fewer edits, then earlier completion. A second restore must independently reproduce the winner. No model output may specify the affected IDs or write general-purpose programs.

The gateway accepts synthetic requests during recovery. The drainer transfers a sealed prefix into both staged VMs, then sends additional committed rows through the active Virtax route at defined checkpoints. HTTP 202 means durable acceptance on this host. Reads and settlement can wait. The journal, supervisor and controller share a failure domain at the host level. A killed promotion worker is recoverable at the tested boundary. The allocation drill proves cleanup on restart, not uninterrupted service after a host loss. A refuse-all outcome leaves the queue pending for an operator. The original VM is removed after inspection. Its evidence is retained, not a permanent immutable disk image.

## Evidence layout

Labs [A](evidence/a/series.log), [B](evidence/b/series.log) and [C](evidence/c/series.log) provide individual receipts, captured inference and final inventories. [Lab D](evidence/d/) contains independent control cases and the recorded live browser run. [boxd-tests.txt](boxd-tests.txt) summarizes checks on Boxd. The signed file list covers this package, including the video, Markdown, text and log files. It excludes generated runs, dependencies, the signature envelope and local OS metadata. Root documentation, workflow files and earlier editions lie outside this signature.
