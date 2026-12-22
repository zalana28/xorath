# XØRATH 4.0 · The Counterfactual Debugger

**Which record first changed when we swapped the pipeline code?** Forkline pauses a Node.js pipeline after a chosen number of records, then runs the remaining inputs through two implementations. It compares every record, so a later correction cannot erase an earlier discrepancy.

## Try it in one command

From this directory with Node.js 24 or newer, run

```sh
node cli.mjs demo
```

No installation, account, database or dashboard is needed for local execution. Order D costs 1,999 cents. At 7%, rounding adds 140 cents while truncation adds 139. The first difference is record 4, where the total falls from 2,139 to 2,138. The cumulative tax stays different on record 5.

## Investigate an actual VM run offline

```sh
node cli.mjs investigate --proof evidence/demo.json --public evidence/issuer.pem
node cli.mjs compare --proof evidence/demo.json --public evidence/issuer.pem
node cli.mjs investigate --proof evidence/stock/stock.json --public evidence/stock/issuer.pem
```

The first command returns one record and its JSON Pointer paths. The second returns every changed record. A missing side of a change means that the value was absent. JSON null is preserved. The stock example models an allocation rule that refuses the last available item.

## Bring your own pipeline

```sh
node cli.mjs run --input example/orders.jsonl --checkpoint 2 \
  --baseline example/baseline.mjs --candidate example/candidate.mjs
```

Supply one JSON value per line and two self-contained ES modules using Node built-ins. For example

```js
export async function step(row, state, { record, log }) {
  state.total = (state.total ?? 0) + row.cents
  log({ record, balance: state.total })
  return state.total
}
```

- Return a JSON value. Store durable logic in the supplied JSON state or workspace files. Each suffix imports its module afresh. Module globals reset at the boundary.
- Use the provided log function. Console streams are outside the trace. Write regular files relative to the working directory. The trace records paths and SHA-256 content hashes after every step. Empty directories, metadata and intermediate writes within a step are outside the comparison.
- Checkpoint N processes records 1 through N using the baseline. Investigation starts at N+1. Choose zero to compare from the beginning. A changed record is a lead for review. Determining which behavior is correct requires domain knowledge.
- Use small deterministic fixtures. Input envelope, each module and each branch trace have separate 750,000-byte budgets. Each file is limited to 4 MiB. Symbolic links fail the run. Every step rescans the workspace and the comparison walks the full trace.
- Run **trusted code only**. Local execution starts three subprocesses with your OS permissions and recomputes the prefix in each. It does not provide isolation. Keep secrets and customer data out of fixtures and evidence. State, outputs and structured logs are visible in proofs.

## Sign and verify

```sh
node cli.mjs keygen --key private.pem --public issuer.pem
node cli.mjs demo --key private.pem --out proof.json
node cli.mjs verify --proof proof.json --public issuer.pem
```

Use new paths. Keep the signing key outside the repository and outside the workload. Pin the public key through an independent channel. The issuer ID is SHA-256 over the DER SPKI. Ed25519 covers the exact UTF-8 payload. The verifier checks the signature, reconstructs the prefix, checks the baseline replay and derives the comparison from the traces. The signature establishes possession of the key. It cannot independently authenticate the operator, hardware, wall clock or truth of a reported run. The included public keys support offline inspection. An attacker who replaces the entire bundle can replace those keys as well.

## Live Virtax

Use a dedicated Virtax 0.1.16 cluster with sufficient space for the source, Point and three restores. Register the repository's xorath-recorder guest service with before-capture and after-start-from-point enabled. See the recorder build target in the parent repository Dockerfile. Use an OCI Node image with /bin/sh, node and sleep. Configure VIRTAX_API and VIRTAX_API_KEY privately on the controller.

```sh
npm ci --ignore-scripts
export VIRTAX_IMAGE=docker.io/library/node@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
export FORKLINE_ALLOW_VIRTAX=yes
node cli.mjs demo --backend virtax
bash check-live.sh ../fresh-live
bash check-stock.sh ../fresh-stock
```

The source runs as UID 10001 and waits for the recorder to initialize. It processes the shared prefix and commits to a random value held in memory. The controller captures a Point and stops the source. Three sequential restores use separate disk copies and networks with IPv4 egress denied. Each reports the same in-memory value, prefix digest and a restore hook. Two identical baseline traces are required. Only the baseline is replayed, so a nondeterministic candidate can still produce a misleading difference.

A live failure never switches to local mode. Cleanup queries only the random session label and checks for remaining machines, Points, disks and networks. After interruption or controller loss, inspect the printed inventory scope manually. Local workers time out after 15 seconds each. Live polling uses a five-minute signal, which does not impose a spending cap or a deadline on every SDK call.

Run `npm test` for the offline suite. The two live scripts allocate real resources, use temporary controller keys and require fresh output directories. See [the lab report](REPORT.md).
