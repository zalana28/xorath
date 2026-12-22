# Forkline engineering record · 22 December 2026 UTC

The [pre-publication follow-up](END-TO-END.md) covers the Boxd organization boundary and scheduling benchmarks. The six earlier campaigns below measure algorithm selection.

**One million transactions, one private change, at most 19 questions.** In the [random browser run](../evidence/qa/virtax-random.json), the investigator locked index **593630** and a change of **−37 cents** before the controller revealed the edit. All four guests resumed from the same partial aggregate. The two clean strategies and the replay produced identical output hashes. Only the edited branch changed. The [custom run](../evidence/qa/virtax-custom.json) recovered index 731042 and +37 cents.

## What the timing supports

After every new guest read and verified the whole CSV, the streaming parser with dense counters (M1) won **10 of 10** processing comparisons over the sequential hash implementation (A). **Neither campaign established a full-trial speedup.** The first read and VM lifecycle took far longer than the computation. A user starting a fresh machine should not expect a 24–29% reduction in waiting time.

| Campaign · run ID prefix | Source prefix | Trials | Parent → finalist | Processing wins | Median reduction | Full trial wins · reduction |
|---|---|---:|---|---:|---:|---:|
| [Original](../evidence/runs.csv) · 8ba4e2a5 | b60641a | 34 | A → M1¹ | 4/5 | +4.80% | Unrecorded |
| [Pilot](../evidence/qa/runs-pilot.csv) · aed21696 | 75e9b3d | 42 | A → M3 | 4/5 | +7.02% | Unrecorded |
| [First read 731042](../evidence/qa/runs-731042.csv) · a2b16387 | de8ecc7 | 46 | C → M3 | 1/5 | −17.82% | Unrecorded |
| [First read 220127](../evidence/qa/runs-220127.csv) · 6a640a27 | de8ecc7 | 46 | D → M3 | 3/5 | +3.32% | Unrecorded |
| [Verified 731042](../evidence/qa/runs-verified.csv) · 71e232bf | de8ecc7 | 42 | A → M1 | 5/5 | **+23.64%** | 1/5 · −4.74% |
| [Verified 220127](../evidence/qa/runs-verified-repeat.csv) · 3ce0aa2b | de8ecc7 | 42 | A → M1 | 5/5 | **+28.86%** | 4/5 · +3.52% |

¹ The first archive used M1 for dense storage alone. The pilot used an earlier parser revision. Its first-read result did not recur on the final binary. All **252** trials are included, of which **218** were run during this QA session. The final binary accounts for 176. The CSV links include warm-ups. Each companion JSON contains the seed, strategy definitions, trial order, guest IDs, checksums, hooks, Point lineage and release events.

### How to read the comparison

- One new P0 restore per trial. All strategies in a campaign start from the same P0. Each gets a warm-up and three seeded screening runs. Four initial strategies compete. Among strategies less than 5% above the minimum median time, peak RSS breaks ties, then CPU time and strategy ID. A stays as control. A parent other than A can also enter the second round.
- M1 combines a 256 KiB block reader and dense counters. M2 keeps the block reader and uses a hash table. M3 changes the parent's storage to dense counters. Raw output must match the reference before ranking.
- Ten new runs form five alternating pairs. Reduction is 100 × (1 − candidate time / control time) per pair. The decision uses the median of these five ratios. A win requires strictly less time. The threshold stayed at four wins and a median reduction of at least 5%. Five pairs on one worker are a decision rule, not a statistical guarantee.
- **First read** begins computation without a guest pre-read. A fresh guest does not imply a cold physical storage cache. After observing first-read variability, we added a separate **verified input** experiment. Each guest computes SHA-256 before opening the entire CSV again for processing. That pre-read can warm the cache. The seed changes the screening order while the data stays fixed.
- Processing covers reading, parsing, aggregation and writing the result. Full trial time starts before restoring a guest and includes the checksum pass, dispatch, output retrieval, guest retirement and result verification. Campaign setup, creation of the original Point and final network cleanup are outside the trial clock. Earlier files lack this timer.

| Seed | Median processing A / M1 | Median input check A / M1 | Median full trial A / M1 |
|---|---:|---:|---:|
| 731042 | 48.66 / 37.10 ms | 1133.60 / 1218.07 ms | 2934.32 / 3153.86 ms |
| 220127 | 50.52 / 35.68 ms | 1293.93 / 1226.90 ms | 3160.08 / 2939.90 ms |

These are separate column medians of the validation rows. Dividing the two column medians will generally give a different answer from the paired decision.

## Test environment and evidence

A temporary Boxd host in Frankfurt provided 8 vCPUs and 32 GiB. An Ubuntu KVM guest with 6 vCPUs and 20 GiB supplied the kernel headers required by virtax_host. Virtax 0.1.16 and its 0.1.16 SDK ran against one cluster, build 8d23ae4870007834. Each experiment guest had 2 vCPUs and 2 GiB. The browser ran on Boxd through a loopback tunnel to the Ubuntu controller. Only the UI tasks marked live dispatched Virtax guests. The automated browser regression also used native local jobs and archived records.

[Inventory](../evidence/qa/inventory.txt) · [Pinned builds](../evidence/qa/build.txt) · [Fault and recovery log](../evidence/qa/host.txt) · [Live browser IDs](../evidence/qa/live.txt) · [Release checks](../evidence/qa/final.txt) · [Operator instructions](OPERATIONS.md)

| Test | Observation on the test host |
|---|---|
| T01 · cluster | Control, ingress and worker reported the same build. The loaded modules include kvm_amd and virtax_host. Final lists of machines, Points, disks and networks were empty. |
| T02 · fork | In the final fault run two P0 children shared marker 10030172202-1. Their boot disks differed. A file written on one was absent from its sibling. |
| T03 · network | Same-network contact succeeded. Cross-network contact failed both ways. An owned HTTP endpoint answered with egress enabled and failed with egress disabled. The SDK still collected files. |
| T04 · output | A–D produced the reference digest. A changed byte from a native output caused the evaluator to reject it. |
| T05 · evolution | Unique registered candidates, parent, reasons and admission decisions appear in the [verified run](../evidence/qa/virtax-benchmark-verified.json). The trials share the same source Point. |
| T06 · validation | Python recomputed order, rankings, five pairs, processing verdicts and available full timings from all six trial tables. |
| T07 · timeout | A 5 ms diagnostic deadline forced one retry on a different machine with zero overlap. A second timeout ends the diagnostic. Measured trials never silently retry. |
| T08 · cost and access | Missing price and inadequate reserve stopped dispatch. A foreign project field returned 422. A second browser session received 404 for both read and cancel. A follow-up [Boxd test](END-TO-END.md) added two organization-scoped credentials, a positive owner control and a remaining-budget refusal with unchanged inventory. |
| T09 · restart | Two cancellations left zero resources. An intentional abrupt controller exit left one machine, one disk, one Point and two networks. Restart reconciled all five and closed both reservations. |
| T10 · reproduction | A fresh Linux dependency installation and native build reproduced the archived probe sequence and four digests. Replays compare outcomes. Linux and macOS timings differ. |
| T11 · rejected proposals | Unknown operators, out-of-domain keys and shell strings failed validation. The native compiler stage had no network. Only reviewed templates can run. |
| T12 · fixtures | A pinned binary processed eight fixtures across three variants, including a hidden skewed set of 30,337 rows. All 24 matched. Ten malformed cases and an altered binary were refused. |
| T13 · continuation | Each of four P50 restores confirmed the prefix hash and common RAM marker. The next guest lacked the previous guest’s file. H, D and R matched the full reference. |
| T14 · invalid resume | Offsets −1 and +1 and an incorrect schema failed. The controller enforced a Point deadline. After deletion the SDK returned no-such-point. This checks the application expiry rule. |
| T15 · budget | Concurrent 400 and 200 requests against 500 admitted one. Unknown prices, 501 and an overrun triggered safeguards. Six independent pools initialized a fresh schema successfully. |
| T16 · blind edit | [500000 −1](../evidence/qa/virtax-500000.json), [999999 +1](../evidence/qa/virtax-999999.json), [500000 +1](../evidence/virtax-first.json), [999999 −1](../evidence/virtax-last.json) and both live UI edits took 18–19 probes. Zero and multiple edits were rejected. The opposite signs at the boundaries came from two different builds. |
| T17 · recorder | Detaching the guest service prevented confirmation and left the start file absent. Reattaching the service and restoring a fresh clean branch produced the reference digest. |
| T18 · audit | A second implementation recomputed the results and metered subtotal. A changed CSV failed the independent comparison and a changed answer failed TypeScript verification. |

## Clean installation and teardown

The [fresh install log](../evidence/qa/fresh.txt) records an unpacked source archive on Boxd. A clean installation, production build, type check, evidence audit, three tamper checks and replay of the live random case passed. The static runner rebuilt to the same digest. The recorder image occupied 22.3 MB according to Docker. We removed the temporary host after the final empty inventory. The release adds the installation receipt and refreshes the metering snapshot and checksums after teardown. The code and dependencies are unchanged.

## Failures retained

The [raw test excerpts](../evidence/qa/host.txt) retain the original failed attempts. The first external control never succeeded, so the final test used a reachable, owned HTTP endpoint. Fixture writes needed the guest application user. Recorder removal moved to the service API because the process was not visible to the workload. The initial API result handling and service initialization race were corrected. The last run is under fault6. Concurrent first-time schema creation hit a PostgreSQL catalog conflict. An advisory lock now serializes it inside a transaction. The quality2 rerun passed all 16 tests in that suite. The [subsequent release check](END-TO-END.md) passed 21 tests.

## Reproduce the checks

From the repository root after installing dependencies, run the following. The audit requires Python 3.11+ with assertions enabled.

```sh
npm run qa
python3 scripts/check-tamper.py
npm run verify -- evidence/qa/virtax-benchmark-verified-repeat.json
npm run replay -- evidence/qa/virtax-random.json
```

The [reservation ledger](../evidence/qa/ledger.csv) and [allocations](../evidence/qa/allocations.csv) use internal budget units. Five API jobs settled 250 of 1200 units with nothing held. CLI experiments bypass that application queue. [Boxd metering](../evidence/qa/usage.json) covers the host. Use the complete flag to distinguish a partial observation from a final bill. The audit multiplies consumed units by the returned rates and allows rounding to microdollars. The logs and SHA-256 manifests are unsigned. They permit consistency checks against a trusted copy and cannot authenticate the provider or guarantee production isolation.
