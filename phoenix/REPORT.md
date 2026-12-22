# PHOENIX on Boxd · 22 December 2026

**20 of 20 synthetic incidents recovered.** The controller promoted the repaired Virtax fork in every incident. Across 20 final ordered ledger comparisons, 2,200,040 rows matched their independent reference calculations. The sample contains no missing acknowledged ID, duplicate row or incorrect final amount. These measurements describe a controlled workload with a single writer.

## Design and evidence

[Lab A](evidence/a/series.log) ran seeds 1–12. [Lab B](evidence/b/series.log) ran seeds 13–20. Each Frankfurt Boxd host ran its own nested, single-node Virtax 0.1.16 cluster. The hosts used the same fault family with different synthetic amounts and rebates. They did not fail over to each other. Both used a local Qwen2.5-Coder 1.5B Instruct Q4_K_M CPU model.

Every run began with 99,000 correct charges followed by 1,000 incorrect charges. The first HTTP audit returned 200 and SQLite integrity returned OK, while the business rules failed. Payment 99,001 in [incident 1](evidence/a/1.json) had an amount of 8,672 cents and a rebate of 27. The faulty code charged 8,559. Rounding the fee up to 87 and adding it before applying the rebate produced 8,732.

The two labs generated their own edits on the first run after Point capture. The 18 later incidents reused those proposals. In both [A](evidence/a/model/attempts.json) and [B](evidence/b/model/attempts.json), the validator rejected integer division in the initial SQLite fee expression. A separate [early attempt](evidence/rejected.json) exhausted its retries because the parser did not handle Markdown delimiters. The measured generator strips a single pair of delimiters, validates the expression, and tests the result. The initial service smoke test and a separate six-restore pilot are excluded from all cohort totals.

## Why the winner qualified

| Remedy | Stored errors after intervention | Failed canaries per 50 | Outcome over 20 runs |
| --- | ---: | ---: | --- |
| Restart service | 1,000 | 50 | 20 rejected |
| Deploy older version without rebates | 1,000 | 48–49 | 20 rejected |
| Repair two code modules | 1,000 | 0 | 20 rejected |
| Reconcile SQLite alone | 0 | 50 | 20 rejected |
| Repair code and reconcile SQLite | 0 | 0 | 20 promoted |
| Repeat repair from the same Point | 0 | 0 | 20 standby VMs |

Five parallel trials and one independent confirmation per incident produced 120 distinct restores. The first five VM execution windows overlapped in all incidents. Each had its own disk and network. A nonce in memory linked them to the same source. The guest agent recorded hook order, CPU time, RSS, descriptor count and process I/O. These are process measurements, not hypervisor page-sharing estimates.

## Timing

Times use nearest-rank percentiles. p99 equals the slowest observation in a 20-run sample. The clock starts at the incident audit response for recovery, excluding initial image preparation and ledger seeding.

| Measurement | Samples | p50 | p95 | p99 |
| --- | ---: | ---: | ---: | ---: |
| Fence source and capture Point | 20 | 0.784 s | 1.146 s | 2.501 s |
| Queue acceptance per 100 payments | 2,000 | 3.62 ms | 11.25 ms | 18.92 ms |
| First verified traffic activation | 20 | 0.333 s | 6.970 s | 7.317 s |
| All verified route changes | 60 | 0.367 s | 7.236 s | 9.431 s |
| Recovery with a prior proposal | 18 | 40.14 s | 47.01 s | 47.01 s |
| Recovery across both labs | 20 | 41.37 s | 51.09 s | 51.45 s |
| Full drill through cleanup | 20 | 63.23 s | 75.47 s | 77.73 s |

The two model runs took 12.09 s and 11.42 s. Recovery with fresh inference took 51.45 s and 51.09 s. The route measurement includes Ingress, a loopback tunnel, readiness checks, write rejection, ledger auditing and writer activation. Five first activations in Lab A exceeded six seconds. The observations do not isolate a cause. The 10,000 queued writes per incident were a short burst during the trial window. Reads and writes were sampled around handoffs. No continuous uptime or latency SLA was demonstrated.

## Safety checks

- The controller compared ordered hashes for every ID, amount, rebate, fee and total after replay. It sent two additional live payments per incident, retried each, and attempted conflicting ID reuse. Across 40 duplicate submissions, no new row was added. All 40 conflicts returned HTTP 409.
- A [separate rollback test](evidence/stale.json) used two additional restores. One target was a payment behind. The controller detected that at 294.89 ms, kept the stale writer fenced and restored the original active writer at 7,093.36 ms. Retrying the payment returned HTTP 200 and inserted zero rows. These two restores are excluded from the 120.
- All 20 original VMs hibernated and woke. Each rejected a database write under query-only mode and retained the pre-recovery hash. [Lab A inventory](evidence/a/inventory.log) and [Lab B inventory](evidence/b/inventory.log) list no remaining VM, Point, disk, network or port.
- The [regression transcript](evidence/regression.log) records 64 passing v4/v5 tests. The [PHOENIX transcript](boxd-tests.txt) records the new checks. Signed files are enumerated in [the manifest](evidence/signature.json). The post-signing transcript and these notes are outside the manifest.

## Limits

A trusted controller supplies domain rules, order IDs and a known schema. Its journal and the worker share a physical failure domain within each lab. This experiment does not establish crash-proof coordination, real payment settlement, automatic multi-region recovery, general-purpose AI coding or resistance to a compromised lab operator. The controlled stale-target drill is separate from the ordinary handoff path. No production traffic was handled.
