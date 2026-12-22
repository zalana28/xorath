# End-to-end benchmark and Boxd access controls

Measured in Frankfurt on 22 December 2026 UTC. The workload consists of identical M1 jobs. Each restores a new VM, verifies the input and aggregates one million rows. Each output must match the reference before the job finishes.

**Twenty jobs took 87.27 s with two VMs at a time sharing a Point, versus 125.06 s across two serial launches.** The difference is 30.22% less elapsed time. This comparison combines scheduling and Point reuse. It has one pooled sample. The strongest repeated evidence comes from the matched two-job groups below.

## Time to finish 20 jobs

![Measured times for 20 jobs and the paired latency comparison](batch.png)

| Configuration | Source Points | Fresh VM restores | Measured elapsed | Jobs per minute |
|---|---:|---:|---:|---:|
| Serial, separate invocations | 2 | 20 | 125.06 s | 9.60 |
| Two at once, separate invocations | 2 | 20 | 117.64 s | 10.20 |
| Two at once, [shared Point](../evidence/e2e/batch-pooled-1.json) | 1 | 20 | 87.27 s | 13.75 |

The first two rows sum two observed ten-job runs each. The last row uses two groups of ten in a single invocation. Each run starts its clock before controller workspace creation. It stops after retiring guests, checking output hashes, removing temporary resources, checking scoped inventory, closing the client and deleting the workspace. Host provisioning, CLI startup and writing the audit JSON fall outside that clock. Sharing the Point took 25.82% less time compared with two independent parallel invocations.

## Isolate the scheduling effect

The [first](../evidence/e2e/batch-pairs-1.json) and [second](../evidence/e2e/batch-pairs-2.json) campaigns each start from their own ready Point. Each pair compares two serial M1 jobs with two overlapping M1 jobs. We reverse the order after each pair and start the second campaign in the opposite order. A pass requires at least four wins in five and a median time reduction of at least 5%. A reduction is 100 × (1 − parallel / serial) per pair. The median is taken over the five ratios. No timed jobs were retried.

| Series | Parallel wins | Median time reduction | Decision |
|---|---:|---:|---|
| Serial first | 5/5 | +22.95% | Pass |
| Parallel first | 5/5 | +17.83% | Pass |

| Median measurement | Serial | Parallel |
|---|---:|---:|
| Finish two jobs from a ready Point | 6.97 s | 5.70 s |
| Individual job including VM lifecycle | 3.54 s | 5.58 s |

The individual median used 20 observations per policy. It took 57.62% more time per job with overlap. The scheduler optimizes the time to finish a group. Use the serial strategy screen for comparing isolated processing times.

## Cold runs

Each row includes a new source, a new Point, ten private restores and final cleanup. The Boxd host and Virtax installation remained running. Timing is from the controller's monotonic clock. Small differences between the sum of stages and the total include orchestration and logging.

| Run | Width | Setup | 10 jobs | Cleanup | Total |
|---|---:|---:|---:|---:|---:|
| [1](../evidence/e2e/batch-cold-1.json) | 1 | 30.53 s | 31.88 s | 19.0 ms | 62.43 s |
| [2](../evidence/e2e/batch-cold-2.json) | 2 | 31.70 s | 28.01 s | 18.5 ms | 59.73 s |
| [3](../evidence/e2e/batch-cold-3.json) | 2 | 32.01 s | 25.89 s | 12.1 ms | 57.91 s |
| [4](../evidence/e2e/batch-cold-4.json) | 1 | 29.03 s | 33.58 s | 19.4 ms | 62.63 s |

The cold comparisons gave **+4.33%** and **+7.53%** reductions. Two pairs do not meet the five-pair decision rule. [Raw group times](../evidence/e2e/batch-times.csv) repeat the same setup, cleanup and total fields for groups in a run. Count those fields once per run.

## T08 · provider, session and budget checks

All controls passed for the authorized fixtures.

| Scope | Positive control | Negative control |
|---|---|---|
| [Boxd organizations](../evidence/e2e/t08.json) | The owner credential listed and read the running fixture. Both credentials could list their regional fleet. | The second organization did not list the fixture. Lookups by fixture ID and by name both returned “no machine”. |
| [Application sessions](../evidence/e2e/controller.json) | The owner started a real Virtax run and observed a restored VM. | Another session received 404 for read and cancel. The foreign project field returned 422. |
| [Remaining quota](../evidence/e2e/controller.json) | Effective cap 225, already spent 200, held 0. A reservation of 50 would fit an empty budget. | With only 25 left, the valid request returned 409. Four jobs, four allocations, the same ledger and zero resources were observed on both sides of the request. |

Two short-lived member credentials belonged to separate Boxd organizations under the same authorized account. Both were revoked. The original CLI organization was restored. This observation applies to the private machine control plane. Testing used no destructive cross-organization operations, separate human users, shared fleet fixtures or other accounts. The records are sanitized observations, unsigned and independently checkable for internal consistency. Application budget units and Boxd charges are separate.

## Negative results and limitations

- The [initial attempt](../evidence/e2e/interrupted.txt) staged a copy in the source VM. A restored machine exited before producing valid output. Cleanup left no resources in scope. The interrupted attempt is excluded from performance decisions.
- Copying the CSV to each restored guest from the controller increased median M1 job time by [27.83%](../evidence/e2e/e2e-731042.csv) and [35.30%](../evidence/e2e/e2e-220127.csv). Regenerating the identical bytes in guest memory increased it by [20.92%](../evidence/e2e/generated-731042.csv) and [8.18%](../evidence/e2e/generated-220127.csv). Both experiments retained the per-guest SHA-256 gate. The released scheduler reads the original disk input.
- Four exploratory I/O archives and two [preliminary](../evidence/e2e/batch-preliminary-1.json) [schedules](../evidence/e2e/batch-preliminary-2.json) used an absolute timestamp in a relative cleanup calculation. Their negative cleanup fields are invalid. They are kept unchanged for provenance. Their cleanup values and preliminary scheduling results do not enter any release comparison. The corrected clock uses a single origin. Both schedules were rerun. The verifier rejects negative cleanup in all release batches.
- One nested KVM worker, synthetic data and a small number of pairs limit generalization. Parallel execution needs up to two 2-vCPU, 2-GiB guests at once. The trials share one host, so changes in scheduling and storage load can affect results. There is no production SLO or cost reduction claim.

## Reproduce

From the repository root, run `npm ci`, then `npm run qa` and `python3 scripts/check-tamper.py`. The [operator guide](OPERATIONS.md) describes the live runs. The archive includes trial histories, Point IDs, guest hooks, distinct resource identifiers, checksums, concurrency observations and final inventory checks. The [original report](RESULTS.md) covers the blind search and the six algorithm-selection campaigns.

## Release verification

A fresh Boxd machine in Frankfurt ran the release candidate with live Virtax access disabled. The [Linux log excerpts](../evidence/e2e/check.txt) include a clean install, production build, type check, six simultaneous database initializations, 21 passing tests, archive audits and rejection of altered results. Replay independently reproduced the saved answer at index 593,630 with a delta of −37 cents and matched all four output hashes. This installation check replays previously captured evidence. The earlier timing trials used live Virtax.

The [benchmark host receipt](../evidence/e2e/usage.json) reports deletion and a settled USD 0.592324 for the entire host lifetime, including idle time. The audit recomputes the amount using the returned unit rates. The [installation host receipt](../evidence/e2e/install-usage.json) covers a separate machine. Check its `complete` field before using the cost. Both machines were deleted.

Each release batch ends with an empty inventory check for its session and a resource release event. The benchmark host expired before a final cluster-wide inventory could be copied. The earlier QA inventory belongs to a different run. The installation excerpts, installation receipt, updated documentation and evidence manifest were added after the clean install. Source code, lockfile and trial records were unchanged.
