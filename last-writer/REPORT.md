# The Last Writer · Boxd field report

Payment **#170041** had reached a durable client journal, but neither database had a copy. We removed the primary Boxd machine. The surviving Virtax VM returned the correct invoice over HTTP after replay. It charged 11,586 cents on 579,265 cents, applied a 96-cent rebate and returned a total of 590,755 cents.

The [recorded handoff](evidence/loss.json) includes both initial VM receipts, the standby's earlier refusal, all admission timestamps, promotion proof, four ledger comparisons and final readbacks. The operator signed this bundle. The provider did not attest to its contents.

## What changed from the original experiment

The previous [30-run benchmark](../immortal/REPORT.md) used one fixed plan pool. Frozen Qwen B was eligible on all 30. The new tests vary the billing contract, regenerate proposals from actual guest code and ask if alternatives outperform that fixed patch. The cohorts below are independent of those 30 runs. They use the same synthetic payments application, 169,000 protected historic rows and 1,000 more recent invoices per ledger.

## 1 · Blind repair

Before corruption, the issuer records an ordered manifest of invoice IDs, protected exceptions and row hashes. The diagnostic function compares the 1,000 recent guest rows to those hashes. It refuses a protected mismatch. It does not need a list of correct amounts. An external business contract and committed invoice history are still required.

The generator receives two deployed modules, the block size, the rounding rule and three faulty examples. It runs Qwen2.5-Coder 1.5B locally on CPU. Its parent checks the hashes of the live modules, records the model transcript and writes a seal before drawing a random nonce for the 128 probes. These probes include boundary cases. Their IDs and amounts exclude the model samples. The same inputs go to every candidate in one race. All candidates must also reproduce the exact ordered ledger and pass the SQLite integrity check.

The evaluator derives expected charges using integer arithmetic independently of generated JavaScript and SQL. The parent process has the fixture and contract. The model interface excludes expected rows and test inputs. This is a controlled evaluation with a trusted runner. It does not provide process isolation against a malicious operator. The transcript and timing are operator evidence, with no third-party timestamp.

## 2 · Seven futures

Each Point produced seven restored VMs. Every receipt records a unique machine, disk, network, matching in-memory marker, lifecycle hooks and both before and after digests. The model proposed three complete expression sets. Two more proposals translate its JavaScript to scoped SQL. The other two controls are a restart and the original frozen patch. Ties prefer fewer changed cells, then the earlier slot. The first prediction means the first format-valid set. Invalid syntax can trigger a retry.

| Block in cents | Rule | Damaged invoices | Selected | Model time | Fork race |
| ---: | --- | ---: | --- | ---: | ---: |
| 100 | Up | 739 | Frozen Qwen B | 31.27 s | 41.87 s |
| 50 | Up | 738 | Boundary + compiler | 29.13 s | 34.02 s |
| 200 | Down | 738 | Boundary prompt | 32.45 s | 38.62 s |
| 80 | Nearest | 738 | Refused all | 32.70 s | 38.22 s |
| 125 | Up | 738 | Boundary + compiler | 30.24 s | 35.12 s |
| 40 | Down | 738 | Boundary prompt | 34.01 s | 35.09 s |

The seven-way selection passed 5/6, frozen B passed 1/6, and the first raw strategy passed 0/6. **Boundary + compiler also passed 5/6 alone.** This does not establish a benefit over always using that strategy. The comparison measures correctness on matched snapshots. It is not a speedup or cost comparison against a single VM. Fork time starts after generation and stops once all trial RPCs return. [Odd cases](evidence/sun/batch.log) and [even cases](evidence/moon/batch.log) preserve the initial result.

### Learning from intact invoices

In [case 4](evidence/moon/race-4-9c313401.json), every branch failed. The model rounded up instead of rounding to the nearest block. We designed a second experiment after seeing this result. [The learner](learn.mjs) extracts possible divisors and total expressions from prior live proposals, then uses 16 intact, non-legacy invoices from the fresh guest to choose a rounding operator and total expression. An ambiguous fit stops the attempt. This bounded search enumerates three rounding modes and requires model-suggested arithmetic. It does not infer arbitrary application semantics.

On new Points the learner passed **6/6** with 128 new hidden payments per case and HTTP activation of each repaired guest. Follow-up probes exclude amounts in the training rows, three examples and original holdouts. The [80-cent rerun](evidence/moon/learned-4.json) took 23.08 s including resource cleanup. These runs reused prior proposals, so they exclude fresh inference. The original refusal remains in the first table.

### Prospective check

We froze the learning and prompt code at local commit `9e1a5b2` before [drawing three new rates](evidence/prospective/policies.json) on the surviving Boxd lab. Each of these races generated fresh proposals, then compared four VMs from one new Point. The learner consumed the same model proposals and 16 healthy invoices. [Full run log](evidence/prospective/future.log).

| New policy | Frozen B | First prediction | Boundary + compiler | Receipt-guided |
| --- | --- | --- | --- | --- |
| 58 cents, nearest | Fail | Fail | Fail | Pass |
| 116 cents, down | Fail | Fail | Pass | Pass |
| 184 cents, up | Fail | Fail | Pass | Pass |

These are eligibility counts. The compiler strategy won the two ties under the fixed ordering. Three new rates on the same schema are a small prospective check. The rule family and workload generator remain known.

## 3 · Loss of the primary Boxd machine

Two new private Frankfurt Boxd machines each ran a separate nested Virtax cluster. Each independently restored and checked the eligible 50-cent repair on a fresh Point. The second host had a staged writer. An external witness on the operator computer accepted synthetic HTTP payments into SQLite with full synchronization. It operated a private tunnel and Boxd CLI control path. All timestamps use the witness's monotonic clock.

| Elapsed | Recorded event |
| ---: | --- |
| 2.753 s | The primary committed 40 new payments. |
| 5.260 s | The standby held 23 rows. It was 17 behind. |
| 5.397 s | #170041 was accepted into the journal. Closing and reopening preserved all 41 receipts. |
| 7.535 s | The witness requested permanent removal of the primary Boxd machine. |
| 8.635 s | The CLI confirmed destruction. |
| 10.825 s | A fresh list omitted the primary. The standby ID still matched. |
| 10.844 s | The witness signed a run-specific promotion for 73 accepted payments. |
| 13.433 s | The witness verified the active writer over HTTP. The standby had inserted 50 missing rows. |
| 18.124 s | A final drain and a new payment brought the ledger to 170,099 rows. |

The witness admitted 46 payments strictly between confirmed destruction and the active response. **4.798 s** measures confirmed deletion to verified takeover. **5.898 s** includes the removal call. Both include CLI and transport overhead. These are single observations. HTTP 202 means durable admission only. Deletion time is the provider command response, not a measurement of physical power loss.

Missing proof and a proof signed by another key were refused. A repeated promotion after activation was refused. Replaying the entire payment batch produced zero new inserts. A changed payload for an existing ID produced HTTP 409. The verifier checks the ordered digest, count, invoice values and sampled HTTP readbacks. All 99 accepted IDs were reconciled exactly once in the final ledger.

The two Boxd machines may share physical infrastructure. The witness, its journal, the standby and the provider control plane survived. This is a controlled deletion with explicit authorization, not automatic detection of arbitrary outages, distributed consensus, cross-region replication or a zero-downtime guarantee. A surviving client can continue queueing during the switch. Requests do not automatically settle if the witness is lost.

## Totals for this extension only

17 distinct Points and 62 distinct restores comprise 42 initial trials, six follow-up trials, two host-loss restores and 12 prospective trials. The 7,936 probe results count repeated evaluation of the same inputs across competing VMs. The Python verifier recomputes those results and the ledger independently. See [reproduction steps](LAB.md). The private signing key, cloud identifiers for the two outer machines, access tokens and model weights are excluded from the package.
