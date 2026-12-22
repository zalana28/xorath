# IMMORTAL · Boxd field report

**30 of 30 recoveries verified.** The final ordered ledger matched its independent reference for all 5,116,981 rows across the 30 runs. This totals 5.1 million seeded rows and 16,981 fresh payments. Each synthetic ledger is a separate experiment. No fresh acknowledged ID was missing, duplicated or mispriced in any final comparison.

## Scope and workload

Three independent Frankfurt Boxd machines ran ten incidents each, using nested KVM, eight vCPUs, 32 GiB host memory and one Virtax 0.1.16 cluster per machine. A fourth host ran fault controls and the browser demo. The hosts did not replicate state across clusters. Six profiles ran five times each, with different inputs. These profiles cover rounding drift, fee sign reversal, omitted rebates, a stale import, mixed corruption and a code-only regression. They share a payment schema and a trusted business reference.

Each Point yielded seven competing VMs and an independent repeat of the winner. Across 240 restores, the verifier checked the in-memory commitment, the original digest, lifecycle order, separate machine, disk and network IDs, SQLite integrity and future-payment probes. In every batch, the last of the seven reached running before the earliest result. The minimum overlap of the seven running-to-result intervals was 21.21 s. This is wall time including I/O and scheduling.

[Lab A](evidence/a/series.log) · [Lab B](evidence/b/series.log) · [Lab C](evidence/c/series.log) · [Live UI](evidence/d/browser.json) · [Failed-candidate control](evidence/d/refused.json)

## What the model got wrong

The local Qwen2.5-Coder 1.5B Q4_K_M model generated four candidate pairs of source and SQL repairs per cluster. Fixed sampling seeds produced identical transcripts on A, B and C. The 30 incidents reused those pools. These results do not measure fresh inference per incident. [Transcript](evidence/a/model/attempts.json) and [compiled proposals](evidence/a/model/patch.json) include wrong answers. Qwen A used integer division before CEIL and added an extra cent. Qwen C subtracted fees. A syntactically valid proposal reached a real fork even when the arithmetic was wrong.

Of 210 competing trials, 165 failed one or more checks. Qwen B won 25 incidents. The code-only strategy won the other five because the stored payments were already valid. The selected remedies corrected 19,673 distinct invoices with 25,733 column writes, excluding the repeat VM. Final comparisons preserved the 169,000 fixed-rate rows per run and the valid exceptions interleaved among recent invoices. [Run 1](evidence/a/1.json) changed 909 fees and 909 totals. [Run 12](evidence/b/12.json) performed no SQL repair.

## Timing

Nearest-rank percentiles in milliseconds. The first three rows cover different boundaries.

| Measurement | Samples | Median | p95 | Maximum |
| --- | ---: | ---: | ---: | ---: |
| Gateway POST to 202 | 16,981 | 5.92 | 12.41 | 204.58 |
| Route request through active confirmation | 60 | 260.81 | 619.80 | 639.12 |
| Successful transfer including preflight | 60 | 735.49 | 902.76 | 1,544.66 |
| Stale target refusal | 30 | 290.53 | 331.85 | 352.16 |
| Injected fault through handoff attempt and rollback | 30 | 1,295.16 | 1,769.64 | 1,800.38 |
| Incident diagnosis through first recovery | 30 | 53,260.57 | 58,716.49 | 59,781.76 |
| Full incident through cleanup | 30 | 73,903.81 | 78,935.67 | 79,887.67 |

Successful transfer samples include the initial activation and the final handoff. The interrupted handoff measures the successor's successful attempt. Time spent in the killed process, checkpoint recovery, injected fault drills and the final drain is included in full incident time. Full time starts before source VM creation and excludes base-image preparation, cluster installation and inference. Recovery begins after the first HTTP audit and ends at first activation. There is no claim of subsecond full recovery.

The same loopback endpoint accepted 13,521 payments during fork trials. All new requests returned 202. A separate duplicate returned 202 with zero insertions and a conflicting payload returned 409 on each run. The client is a closed-loop synthetic producer with a 105 ms pause. The largest observed interval between adjacent acknowledgements was 508.78 ms. This establishes continuity at the tested request times, not continuous availability under high load. The raw Virtax backend is fenced during trial evaluation. Durability relies on a local SQLite journal and a surviving host.

## Failure evidence and boundaries

- Stale target rejection ran before writer demotion or a route request in all 30 runs. An independent post-route exception forced rollback in all 30.
- Ten intentional SIGKILL events interrupted the promotion worker after the target route and before activation. All ten successors confirmed the checkpoint and finished. The exclusive SQLite lock is local. Neither distributed consensus nor arbitrary crash recovery was tested.
- [Lab D](evidence/d/drill.json) terminated a separate allocator after capturing a Point. Reconciliation removed the recorded scopes. In a separate refusal test all five strategies failed. All 239 accepted requests survived journal reopen as pending work. These are excluded from the 30 completed ledgers. No backend was activated.
- [The 60-second recording](immortal.mp4) is a separate live Chromium run on D, edited for time. Its 550 new payments, eight restores and one interruption are also excluded from the benchmark. The UI compares archived originals with the expected invoices and checks the complete final digest.
- Forensic inspection verifies the original state after wake. A read-only SQLite connection, file permissions and a rejected write provide application-level protection. A privileged host could still change that disk. The recorder and the guest workload are trusted. The authentication token is shared within a guest.
- Lab D used the release entry point. A–C started before adding live UI events, a diagnostic receipt for refuse-all and a manual crash override. [This diff](evidence/benchmark.diff) reconstructs their live.mjs from the release version. Its SHA-256 is `e9c9b4a32165dc432bd02fc52644bea97ae96e877ce724c40bf953b41d45f144`. The normal batch schedule and evaluation logic were unchanged.

## Supplemental experiment · four deaths in one handoff

The 30-run benchmark above was frozen at local commit `8285d07`. The benchmark diff applies to **that commit**. The following tests exercise the subsequent controller and inference revisions separately, without folding them into the original numbers. The recording shows the earlier single-interruption run.

In both new trials, we read the actual deployed fee and total modules from the running VM, checked their hashes, and passed the source plus three observed failures to Qwen. The model received the pricing contract and general arithmetic guidance. No reference ledger or explicit decimal denominator was provided in this mode. Candidate **C** won both races, correcting 455 fees and 454 totals. The original static model pool would have picked B. The two new pools use the same seed, model and workload. This tests one fresh synthesis scenario twice. The verifier still has access to the complete expected release ledger.

| Separate Lab D run | Inference | Time to first recovery | New payments | Final count |
| --- | ---: | ---: | ---: | ---: |
| [Nested gateway](evidence/stress/fresh/incident.json) | 23.01 s | 70.49 s | 768 | 170,768 |
| [Outer gateway](evidence/stress/outside/incident.json) | 23.11 s | 67.11 s | 746 | 170,746 |

Four successive processes died inside **each** handoff. After demotion, both VMs were staged and the route still pointed to the old writer. After the route moved, the next worker observed two staged VMs with the new route. After the network audit, the fourth repeated verification and activated the target. It died before saving the decision. The fifth found an already active target, verified its identity and ledger over RPC and HTTP, and confirmed the existing writer. The diagnostic checkpoint is no longer used to decide whether to resume. The first log's final label “controller normal” reflects the default seed schedule. The four exit signals and discovery sequence record the injected matrix. The outer run corrected that log label.

The outer gateway used one address for all 746 POSTs and 96 sampled GETs. It returned 94 pending receipts and two verified active-guest responses from different VMs. Both ledgers matched the full expected histories. No process was elected by the existence of a checkpoint file. This does not prove safety for an arbitrary network partition, power failure or supervisor crash. The worker lock is local, and the serving cursor in the gateway is volatile. Durable admission is independent of successful settlement.

The [first attempt](evidence/stress/parser-rejection.log) stopped before promotion when the model wrapped a column assignment in backticks. [The transcript](evidence/stress/parser-attempts.json) is retained. The parser now unwraps markup before extracting the right hand side. See the [fresh VM input](evidence/stress/outside/observed.json), [model attempts](evidence/stress/outside/model/attempts.json), [controller log](evidence/stress/outside/series.log) and [final inventory](evidence/stress/inventory.log).
