# Forkline · XØRATH 3.1 Championship Edition

The two new Boxd machines in Frankfurt ran separate single-node Virtax 0.1.16 clusters. Each used nested KVM, six guest CPUs and 20 GiB of memory inside an 8-vCPU, 32-GiB machine. Placement on different physical hosts was not established. The original observation is retained for comparison.

## What improved

Both new workers finished a batch of 20 jobs in under 80 seconds using a single source Point and two concurrent VMs. Each job restored a private machine, verified the same million-row input and returned the expected aggregate. The two new campaigns cover 200 job restores across 14 source Points. The baseline adds 100 earlier restores.

| Worker | Serial, two launches | Parallel, two launches | Parallel, shared Point | Less time vs serial | Less time vs parallel |
|---|---:|---:|---:|---:|---:|
| [A](../evidence/championship/a/) | 119.40 s | 106.66 s | 78.87 s | 33.94% | 26.05% |
| [B](../evidence/championship/b/) | 116.90 s | 95.79 s | 76.49 s | 34.57% | 20.14% |
| [Original](END-TO-END.md) | 125.06 s | 117.64 s | 87.27 s | 30.22% | 25.82% |

The first two columns sum two independent ten-job launches. The third measures two ten-job groups in one invocation. Each worker has one pooled observation. The comparison combines scheduling and the avoided cost of a second source setup. The clocks include allocation, checks, cleanup and final inventory verification. They exclude provisioning Boxd, installing Virtax, starting the CLI and writing the proof. Only the timing of a group improves consistently.

### Isolating the scheduling effect

Each matched comparison starts with a ready Point. Time two identical jobs serially and two concurrently. Alternate the order, then reverse the starting order in a second five-pair series. The decision rule was at least four wins and a median reduction of at least 5% in each series. Compute each reduction as 100 × (1 − parallel / serial) before taking the median.

| Worker | Serial first | Parallel first | Median group, serial → parallel | Median individual VM, serial → parallel |
|---|---|---|---:|---:|
| A | [5/5 · 34.93%](../evidence/championship/a/batch-pairs-1.json) | [5/5 · 23.48%](../evidence/championship/a/batch-pairs-2.json) | 5.62 → 4.30 s | 2.77 → 4.22 s |
| B | [4/5 · 10.80%](../evidence/championship/b/batch-pairs-1.json) | [5/5 · 12.99%](../evidence/championship/b/batch-pairs-2.json) | 5.96 → 5.24 s | 3.07 → 5.14 s |
| Original | 5/5 · 22.95% | 5/5 · 17.83% | 6.97 → 5.70 s | 3.54 → 5.58 s |

The parallel schedule won 19/20 new comparisons and 29/30 including the original. Worker B had one loss. **Single-job latency increased on all three workers.** Prefer serial execution for single jobs and isolated strategy comparisons. These synthetic tests on nested KVM provide no production latency or billing guarantee. The two new workers ran concurrently. Unknown shared physical resources and cache state may affect the measurements.

## What the browser saw

![Live restore sequence on Boxd](restore.png)

The [browser observations](../evidence/championship/live/observed.json) progress from zero to four P50 restores. Each displayed machine prefix, role and ready time must match the [live export](../evidence/championship/live/proof.json). A separate P0 fork prepared P50. The live custom case found +37 cents at index 731,042. The offline player uses a different recorded random case at 593,630 with a delta of −37 cents. Both runs locked their answers before the reveal.

An older archive omitted the per-fork prefix hash. Early UI code treated that missing field as a missing restore. The map now checks the actual P50 hook, matching machine, Point, disk, network and positive ready time. The QA audit separately enforces the prefix hash on campaigns that recorded it. Browser tests wait for the asynchronous archive to load before counting branches.

## Access checks

The [machine-token observations](../evidence/championship/scope.json) cover two private Boxd machines under one authorized user. A 120-second token for A could read A before and after lookups of B by ID and by name. Both foreign lookups returned “no machine”. The reverse trial passed too. Machine fingerprints match the two inventory files. Tests accessed metadata only. The earlier [two-organization case](END-TO-END.md) and the application session and budget checks remain separate. No second human account was available. Public authentication, cross-user isolation and hostile guest containment remain outside this evidence.

## Reproduction

Use the [operator guide](OPERATIONS.md). On A run pairs, cold and pooled, in that order. On B run pooled, cold and pairs. Run one timing command per worker at a time. The pinned runner, dataset, lockfile and Virtax build must match. Each new worker ran seven source lifecycles and used the original cold schedule of widths 1, 2, 2, 1. The old dependency lock is preserved in [v3.0.lock](../evidence/release/v3.0.lock). The release version changed to 3.1.0 without a dependency change.

Run `npm run setup -- --check` to verify a new checkout. Python independently checks paired timings, job intervals, counters, identities and [file digests](../evidence/championship/SHA256SUMS). TypeScript verifies the exported records and recomputes the offline presentation. Evidence is unsigned. The final inventories for [A](../evidence/championship/a/inventory.txt), [B](../evidence/championship/b/inventory.txt) and the [live browser test](../evidence/championship/live/inventory.txt) show zero machines, Points, disks and networks in their respective clusters.

### Release checks

The [Boxd Linux log excerpts](../evidence/release/linux.txt) cover a third fresh machine with live Virtax disabled. The release passed all 24 tests, the paired data audit, tamper checks, random replay, browser tests and offline interactions. A second clean extraction started the console with `npm run setup`. The release contains the same application source and dependency lockfile. The [GitHub Actions history](https://github.com/zalana28/xorath/actions/workflows/verify.yml) shows hosted checks for each revision. The standalone replay and video walkthrough are deployed to GitHub Pages.

Use the `complete` flag in the three Boxd metering records for [A](../evidence/release/usage-a.json), [B](../evidence/release/usage-b.json) and [installation](../evidence/release/usage-ci.json). A false value means the amount can change. Charges cover entire machine lifetimes, including setup and idle periods. All three disposable hosts were deleted.
