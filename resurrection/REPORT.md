# Field notes · 26 December 2026

All four runs used one new, private Boxd machine in Frankfurt with 8 vCPUs and 32 GiB, a nested Virtax 0.1.16 cluster, one etcd 3.6.5 member and Node 24.24.0. Each run used a fresh resource label, separate network and boot disk per candidate, and one allocated TCP port. External guest egress was denied. The same forwarded port was checked with new HTTP connections. The 45-minute host TTL was a backstop. [Inventory and runtime digests](evidence/provenance.json) were retained, and the host was destroyed after export.

## How to read the numbers

| Cohort | Restores | Completed proposals | Eligible indices | Point capture | Disk boot + replay | Restore and collect |
| --- | ---: | ---: | --- | ---: | ---: | ---: |
| [Eight](evidence/eight/cohort.json) | 8 | 8 | 4 | 1.206 s | 6.177 s | 20.170 s |
| [Chaos](evidence/chaos/cohort.json) | 4 | 3 | 1, 3 | 0.563 s | 5.673 s | 12.673 s |
| [Blackout](evidence/blackout/cohort.json) | 2 | 2 | 0 | 0.470 s | 6.195 s | 4.652 s |
| [Abstention](evidence/none/cohort.json) | 2 | 2 | none | 0.516 s | 6.486 s | 4.818 s |

Each row is one observation. Capture time ends when the Point is ready. The disk comparison boots one VM and runs all strategies sequentially in SQLite. The restore column includes machine creation in batches of up to four. There is no speedup claim. The eight-way run took 109.939 s from intent to the served record, including image preparation, controls and fault injection. These are 16 branch restores across four Points. Cold boots and source machines are counted separately.

## What the disk could not tell us

The job file stores 64 inputs. The child quote process samples a gross price and fee. It writes the quote commitment and gross price to a local socket. The parent reads the commitment, checks four queued bytes without consuming them, persists only the commitment, starts a SQLite transaction and parks. The fee remains in the child until a restored parent asks for it.

In the eight-way run the [disk-only restart](evidence/eight/cohort.json) found zero committed rows. It recovered all 64 inputs from the job and requested a replacement quote. $164.58 less $0.82 produced $163.76. Restored processes received $782.25 less $0.35, or $781.90. Every restored pair satisfied the commitment made before capture.

After selection we gave a [fresh replay](evidence/eight/transcript.json) the exact original quote. All eight proposal receipts matched, including invalid proposals. Its measured Python work was 11.727 ms excluding interpreter and VM startup. That is the better option when a complete transcript exists. This experiment demonstrates a gap in ordinary restart with the available records. It does not exclude other checkpointing mechanisms or an application redesigned to log every input. The quote is synthetic and its digest is a consistency check, with no secrecy claim.

## Recovery protocol

1. The operator seals the candidate file by recording its digest, original port ID and Point in etcd. The controller obtains a generation bound to its IPC channel.
2. The broker checks the observed business trace and records the winner with a revision comparison. The winner identity, receipt and nonce stay fixed. Each takeover advances the generation. A stale channel cannot nominate a new target or borrow its successor's generation.
3. The guest accepts a repeated publication of the same identity and receipt. Repeating the operation returns the existing listener. A mismatch or older guest epoch is refused.
4. The broker reads the actual Virtax port. If it still points to the origin, it points the same allocation at the winner. It confirms the target and reads the receipt over HTTP before pruning. A retry after a lost reply checks the existing target first.
5. The broker removes non-winning machines in the run scope. A new transaction uses a stable payment reference. The next try after an unacknowledged insert sees a replay. A separate process later checks the retry, changed amount, row digest, port ID and surviving machine.

The controller process receives no provider key. One loopback socket serializes broker instances on the lab host. A single broker queue orders takeover and provider effects. Etcd CAS protects journal writes. Journal and port updates are separate. Recovery is reconciliation under a trusted operator, not atomic migration or an adversarial security boundary.

## Failure coverage

Each [eight-way](evidence/eight/events.jsonl) and [chaos](evidence/chaos/events.jsonl) drill used one continuous sequence of 12 real SIGKILLs. Seven interruptions followed durable states and five landed after an external action but before its acknowledgement. Both drills kept an old controller alive for eight forbidden commands and one attempt to reuse its successor's epoch. These are controlled repetitions within two runs, not 24 statistically independent trials.

The separate [watchdog](evidence/blackout/watchdog.json) killed its own newly created process group after the chosen record. The observer saw a timed-out health request and launched a new broker. The measured 2.658 s starts after the watchdog confirmed the journal revision and ends after the replacement finished its replay checks. It includes a 1.2 s probe timeout. The value is not a downtime measurement or service guarantee.

There is no automatic recovery for the initial import, broker host loss, a missing cohort file, a lost etcd member, a failed winner or an external actor changing the port. One barrier runs per Python process, with 2–8 candidates. Existing connections end at the cut. The lab recorder still uses a fixed internal control endpoint. The guest and trusted SDK broker run in an isolated lab without tenant authentication.

## Provenance

The operator signature covers the v9 files and reused installer and recorder inputs listed in the manifest. Its public key ships alongside it. A third party must pin that key or the Git commit independently for provenance. No provider signature or external timestamp is claimed.

The [runtime hashes](evidence/provenance.json) identify the deployed engine. Two post-run edits close local SQLite handles and move fixture-specific counts from the live runner to the offline judge. [This reverse diff](evidence/lab-source.patch) recovers the exact lab versions of the two files. In a disposable copy of this directory, run `git apply --unidiff-zero evidence/lab-source.patch` to reconstruct those lab files. The final replay and tests ran locally against the exported evidence. The lab was already closed. The initial local operator shell exited after the chaos run when its wrapper changed during execution. A new client checked the surviving service before export. The recorded VM results did not need to be rerun.
