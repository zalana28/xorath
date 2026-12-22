# XØRATH v5.0 · Autonomous repair and multi-host recovery

Give the engine a broken numeric module, its intended behavior and tests. It generates a change locally, tests the edit in independent virtual machines and applies it to the running lab service. A separate replication experiment uses that exact patch to serve requests while either application host is offline.

**Start with the [results](REPORT.md), [discount diff](evidence/approved-bill/model/repair.diff) and [shipping diff](evidence/approved-ship/model/repair.diff).** The signed evidence is included. The model weights are downloaded separately.

## Verify without a model or Boxd

From this directory with Node 24.24 or newer and npm, run

```sh
npm ci --omit=optional --ignore-scripts
node verify.mjs
npm test
```

The CLI checks the signed manifest, reconstructs the accepted edits, reruns tests, verifies VM and source identities, checks the expected trial outcomes, and recomputes ledger digests from the traffic logs. Use an independently trusted issuer PEM as the first argument to verify.mjs for key pinning. SHA-256 of the lab PEM is `8e3daad91623deee0fd3ab738cc21c812d88f16150df00348449584e3e93adf0`. The signature covers the files named in [the manifest](evidence/signature.json). The operator signed the collected artifacts locally. There is no external attestation of the lab, model, timings or issuer. The separate test transcript is unsigned.

## Generate a new patch

Use a compatible CPU build of node-llama-cpp. The reference environment was Linux x86-64. Use a fresh output directory on each attempt.

```sh
npm ci --ignore-scripts
mkdir -p runs
node model.mjs runs/coder.gguf
node repair.mjs invoice runs/billing runs/coder.gguf
node repair.mjs shipping runs/postage runs/coder.gguf
```

The downloader uses a fixed Qwen revision and validates the weight file against [its recorded hash](evidence/model.json). Prompts and inference run locally. The runtime uses the prebuilt CPU binding. The model may generate different answers between environments.

A project directory contains one .mjs file, contract.json with the source filename, a description and example pairs, and holdout.json with independent pairs. See [invoice](invoice/contract.json). Each pair consists of numeric arguments and one expected finite number. Supply tests and requirements, without proposed replacements. Keep project inputs trusted, small and free of secrets. Receipts include the supplied source and model replies.

The guard accepts one exported, synchronous function with one return expression, one to eight numeric parameters and up to 2,048 source characters. Arithmetic, comparisons, conditionals and six Math methods are allowed. The parser rejects imports, additional declarations, assignments and arbitrary calls. This narrow syntax is part of the experiment. It does not sandbox arbitrary programs.

The model proposes a replacement expression. A bounded search can defer division and move or change rounding. The first expression that passes public examples faces held-out tests. Holdouts never enter the prompt. If a private check fails, approval stops. A candidate passing this phase is still provisional. The original source remains intact.

## Validate on a live service

Install the parent Virtax dependencies with `npm ci --prefix .. --ignore-scripts`. Follow the [cluster setup](../README.md) and [service prerequisites](../heal/README.md). Use a disposable Virtax 0.1.16 cluster. Run from this directory with model dependencies installed.

```sh
node pipeline.mjs shipping runs/shipping-live runs/coder.gguf
node pipeline.mjs invoice runs/invoice-live runs/coder.gguf
```

Each command performs inference, packages the module in a loopback HTTP service, captures its failing state, reproduces the failure on a control VM, tests two independent restores, and checks the repaired source service after another restart. The controller writes approved.mjs only after success. The original lab service is removed during cleanup. On interruption inspect the printed session label. The new module is never automatically installed on an external production system.

## Reproduce the two-replica drill

Use three private Linux machines. The controller owns a single durable SQLite ledger. Each replica owns another SQLite database. All HTTP listeners use 127.0.0.1. Run from a clean ~/xorath directory on each machine, with the same approved invoice module copied as repair.mjs. Install Node 24 and copy tunnel.mjs to all machines. Copy replica.mjs to each worker and gateway.mjs, drill.mjs, exercise.mjs and resilience.mjs to the controller. Set replica hostnames to forkline-ai-blue and forkline-ai-green for the supplied assertions. Configure a service manager to restart each replica on boot.

1. Start `node replica.mjs` on both workers. Run the following links in separate terminals on a trusted workstation. SSH aliases must resolve to those machines, with validated host keys and batch authentication. The processes reconnect after SSH exits.
2. Start the gateway on the controller. Use the actual worker hostnames and the corresponding local bridge ports. For other hostnames adapt the drill assertions.
3. Run the phases below on the controller. Stop and restart only the dedicated lab workers at the marked boundaries. Wait for the link and worker to respond before a rejoin. Start each full drill with empty databases.

```sh
# Workstation, one process per terminal
node keep-link.mjs lab-alias blue-alias 25401
node keep-link.mjs lab-alias green-alias 25402

# Controller in ~/xorath, separate terminal
node gateway.mjs forkline-ai-blue:25401 forkline-ai-green:25402

# Controller, one phase at a time
node drill.mjs healthy
# Stop Blue
node drill.mjs outage
# Restart Blue
node drill.mjs rejoin
# Stop Green
node drill.mjs reverse
# Restart Green
node drill.mjs final
# Stop Blue again
node exercise.mjs down
# Restart Blue
node exercise.mjs back
node resilience.mjs parallel
# Stop both replica services
node resilience.mjs offline
# Restart both services and the gateway, retaining all three databases
node resilience.mjs resume
```

POST /quotes accepts an id, cents and percent. GET /status forces reconciliation. The gateway serializes operations and persists a validated intent before requesting a replica response. A replica must match its hostname, code digest, health canary and ledger prefix. Missing records are applied in order. A divergent prefix is rejected. HTTP 503 means no replica confirmed the request. Reuse the same id and payload when retrying because the intent may already exist. Conflicting reuse returns 409.

This topology tolerates one application-host outage. It requires the coordinator, its durable storage and a working transport. It has no elected controller, no independent second region and no partition consensus. The full ledger is compared on each sync, so this design is intended for bounded experiments. Release placement and SSH setup are separate from autonomous patch generation.
