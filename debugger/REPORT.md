# Counterfactual Debugger · Boxd validation

22 December 2026 · Frankfurt · one disposable 8 vCPU / 32 GiB host · nested Ubuntu with KVM and virtax_host · Linux 7.0.0-48-generic · Virtax 0.1.16 · Node 24.24.0

## Live results

| Experiment | Prefix / rows | First difference | Changed records | Record |
|---|---:|---:|---:|---|
| Tax rounding | 2 / 5 | 4 | 2 | [Signed trace](evidence/demo.json) |
| Identical implementations | 0 / 5 | None | 0 | [Signed trace](evidence/equal.json) |
| Last available unit | 500 / 1,000 | 777 | 224 | [Signed trace](evidence/stock/stock.json) |
| Throw inside candidate | 0 / 5 | Aborted | No proof issued | [Unsigned controller log](evidence/failure.log) |

Each successful run created a source and three independent restores from its own Point. The observed total was nine restores across the three signed runs. The deliberate exception occurred after two additional restores. The controller confirmed each session was empty. A final cluster query returned zero machines, disks, networks and Points. The dedicated Boxd host was deleted.

The first two development probes failed to confirm the capture hook and cleaned up. The final controller checks recorder initialization before starting the pipeline and publishes a P0 marker before capture. Only the completed runs above are represented as signed results.

## What the numbers mean

The tax bug reduced order D's total by one cent. The stock variant changed the acceptance condition from greater-than-or-equal to strictly greater. It left one unit unused. Record 777 changed the decision, then the residual state continued to differ through record 1,000. The 224 affected traces represent one changed allocation decision.

All 11 automated tests passed locally and on Boxd. The suite re-executed the three published fixtures, matched the input, code and worker digests, and compared each full branch trace to the signed record. It also exercised transient differences, invalid boundaries, unstable controls, missing hooks, duplicate networks, invalid signatures, key substitution, symlink rejection and worker errors.

## Issuer fingerprints

- Orders and identical control — `b572a57eeab3067cc4c2fc870d71d492b95300c8846a4fd69b037476c4d58a63`
- Stock allocation — `c26043500ceb1465ea037ff5f64c562b75df50130820c6a03c228667380fbab0`

Keys were generated on the lab controller and removed after testing. The public keys are bundled. These are self-issued lab records. No external identity authority or hardware attestation participated.

## Scope

One worker, small trusted Node.js pipelines and explicit step boundaries. This exercise does not establish production throughput, multi-tenant isolation, arbitrary process attachment, candidate determinism or automatic root cause diagnosis. No v3.1 performance claims are reused here.
