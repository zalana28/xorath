# Boxd validation · autonomous recovery

22 December 2026 · Frankfurt · one 8-vCPU controller and two 2-vCPU application hosts. Virtax ran on nested KVM inside the controller. Local CPU inference used Qwen2.5-Coder 1.5B Instruct Q4_K_M. The model binary was downloaded twice and its SHA-256 matched both times.

## Source repair

| Project | Failure | Autonomous change | Examples + private checks |
|---|---|---|---:|
| Discount | Percent interpreted as a raw multiplier | The model proposed percentage scaling. Arithmetic search moved the division after multiplication to preserve half-cent boundaries. | 6 + 7 |
| Postage | Partial kilograms rounded down | The model proposed rounding the charge. Search moved rounding to the kilogram count and selected ceil. | 4 + 5 |

No approved formula or patch list was supplied. This is a hybrid model and program search system. It learns the problem from a supplied contract and failing examples. It does not infer business intent without examples.

The accepted code also passed **126,106 additional comparisons** against integer arithmetic. Discount used 1,001 cent amounts times 101 percentages. Postage used 5,001 weights times five rates. This finite grid is a regression check, not a proof for arbitrary inputs.

## Virtax

Each of the two applications completed a staged run and a full model-to-VM run. The four successful Points yielded 12 distinct competition restores in total, with one failing control and two successful repairs each. The corrected version also ran on the original lab service and survived an application restart. Both full runs generated exactly the previously tested module hashes.

One additional shipping attempt was rejected after two restores because the proposed release did not pass its guest gate. No approval was emitted. Its code matched the earlier patch. The original logs do not establish the cause. The final adapter reports failed replacement gates and uses a 15-second startup budget and a 5-second HTTP deadline. The final runs retained all semantic checks. See the [rejection](evidence/rejected-run.log) and [final run](evidence/inference.log).

## Host recovery

The invoice module from the staged run was copied to two independent Boxd VMs and the gateway. The [lifecycle log](evidence/lifecycle.log) records three machine stop/start cycles. The [first drill](evidence/drill.jsonl) tested both directions. The [repeat](evidence/extra.jsonl) tested automatic link reconnection and ledger replay. The [additional workload](evidence/resilience.jsonl) tested concurrent retries and total application unavailability.

- All nine requests issued while one worker was stopped returned 200 from the surviving worker. There were eight requests to Green and one to Blue. These were discrete checks after a confirmed stop. There was no continuous traffic measurement of the transition.
- Before tuning, four requests during a Blue outage took 4.43–4.48 seconds. The gateway was restarted with a 2.2-second sync deadline and a 15-second cooldown for failed replicas. The next four Blue-outage requests took 2.70, 1.96, 1.31 and 0.91 seconds. The workloads and transport conditions varied. These samples do not establish a latency SLA.
- The original links were manually relaunched on the first two host returns. The final drill used the reconnecting wrapper. On both Blue rejoins, two missing writes were replayed. A repeated id kept the same sequence.
- Ten concurrent requests with five distinct IDs created exactly five new rows. Conflicting reuse returned 409, negative input returned 400. With both replica services stopped the coordinator returned 503. After a gateway process restart and restored services, retrying the same ID yielded one committed row across all three databases.
- Independent read-only SQLite integrity checks returned OK. Every database held 12 unique IDs with the same ordered row hash. The Virtax inventory was empty. All three temporary Boxd hosts were removed. [Test output](boxd-tests.txt) records 16 new checks and 48 regression checks, all passing.

## Boundaries

The reference application uses a single pure numeric function. Production deployment, arbitrary repository editing, failover of the controller itself, multi-region partitions, third-party attestation and high-throughput concurrent writes were outside these tests. The old inventory benchmark was independently verified offline. The new service experiments did not run 100 concurrent VMs.
