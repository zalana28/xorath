# PARADOX · Boxd field report

All amounts are synthetic cents. These are separate experiments run in Frankfurt on December 22, 2026. Each row below has its own denominator. A replay reads the recorded observations. Only a live run allocates new VMs.

## Where to look

| Capability | Implementation | What we observed |
| --- | --- | --- |
| 1. Continue a Python frame | [vmfork.py](vmfork/vmfork.py) | Two and then eight VMs returned from the same parked call. |
| 2. Move service traffic | [race.mjs](vmfork/race.mjs) | The same allocated TCP port served the source and then the sole qualifying clone. |
| 3. Reconcile an unknown outcome | [disconnect.mjs](disconnect.mjs) | 30 socket drops, 90 competing retries, one debit per account. |
| 4. Fence old writers | [journal.mjs](journal.mjs) | One authoritative etcd record for each synthetic account. A stale generation cannot debit with a new ID. |
| 5. Survive controller failure | [coordinator.mjs](coordinator.mjs) | Ten process exits with one etcd member paused. Exactly one promotion won each race. |
| 6. Refuse to act without a majority | [partition.mjs](partition.mjs) | Five isolated windows. All 50 operations failed at the prerequisite read. |
| 7. Restore an interrupted writer | [writers.mjs](writers.mjs) | Four independent cohorts of 1, 8, 32 and 100 restored VMs. |
| 8. Recover after deleting a primary | [loss.mjs](loss.mjs) · [recovery.mjs](recovery.mjs) | First deletion exposed an election bug. After the fix, the second deletion recovered automatically. |
| 9. Choose or withhold a repair | [trials.mjs](trials.mjs) · [repair.mjs](repair.mjs) | 120 distinct restores across 30 cases. Three SQLite tables checked per repair. |
| 10. Reproduce the verdict | [judge.mjs](judge.mjs) · [independent.py](independent.py) | Two offline implementations and three separate one-ghost live smoke runs, including the packaged build. |

## Why fork the VM?

The Python example keeps an uncommitted SQLite transaction, an open buffered reader and a partial UTF-8 record in a suspended process. A fresh process opening the database would lack the original transaction and Python locals. A Virtax Point lets every contender continue from this exact state. A restart-and-replay design could reconstruct it given an external input history. We did not benchmark that alternative.

[Two continuations](evidence/python/two.json) validated the mechanism before we tested [eight continuations](evidence/python/eight.json). Eight strategies explore three independent choices. Should a payment key include the tenant? Should a changed amount conflict? Should retries be deduplicated? Only one combination returned the five expected decisions in order, 200, 409, 201, 201 and 200. The application retained exactly 66 charges. The job order was shuffled. Index 4 won this particular eight-way run.

- **Memory.** Each restore returned a secret-free, in-memory marker matching the commitment made before capture. PID alone would be weak evidence because the application normally runs as PID 1. The marker, file offset, uncommitted rows, hook trace and distinct VM, disk and network IDs support the claim together.
- **Randomness.** A deliberately cloned generator produced one identical sample in every branch. The controller supplied a different 32-byte seed to each Python module-level generator after restore. All eight samples differed. Other libraries, application-specific generators and external sessions need their own lifecycle handling.
- **Time.** The guest recorded its monotonic clock on both sides of the call. The controller measured 81.905 s from starting the eight-way run through the verified response, including image preparation. The Point was ready and the source stopped at 63.238 s. No decision compares guest clocks. Deadline rebasing and general clock continuity remain untested.
- **Connectivity.** The application closed the old listener before capture. The winner bound its private address after restore. The controller pointed the original Virtax port at the winning VM, removed seven losing VMs and used a fresh HTTP request to check the exact rows. We did not preserve open TCP streams.
- **Effects.** No guest received a provider credential. Test VMs used separate networks with outbound IPv4 denied. A trusted controller compared results before claiming an empty etcd key. A second claim failed. The published endpoint was read-only. Port redirection and the claim were separate calls. A controller crash between them could delay availability.

The prototype supports one cooperative checkpoint, one specific validation contract and two tested widths. A general Python SDK would need application-defined validators, crash recovery between reservation and routing, and resource adapters for arbitrary open handles. The workers are trusted test programs. The mechanism has no claim to isolate malicious code from every side channel.

## What do the fault tests establish?

**T1 · Lost reply.** A real loopback HTTP client on C saw a broken connection before commit, after commit or after a change of owner. Each of the [three sets of ten](evidence/outer/cuts.json) used three competing retries. All successful responses identified the same receipt. This test used controller-side clients and an actual journal.

**T2 · Failed coordinator.** A terminated its own child coordinator and paused its local etcd process for 6.3 seconds. Two candidate identities on B raced after lease expiry. One could commit. The stale owner was refused after it returned. From B's readiness marker through verification of Q, the median was **3.415 s** with a range of **3.178–3.491 s** across ten trials. See [A](evidence/outer/double2-a.json) and [B](evidence/outer/double2-b.json). The promotion loop ran on Boxd. We did not physically disconnect the operator laptop.

**T3 · Lost majority.** On two lab hosts we temporarily blocked outgoing peer traffic on TCP 2380 in both directions of established connections. C attempted five payments and five promotions per window. All 50 attempts stopped at the required linearizable read, so this measures the client refusal path. The same revision was visible after reconnect. Each post-recovery retry succeeded. [Observation windows and errors](evidence/outer/split2-c.json) are compared to A and B's timestamps, assuming the Boxd clocks were sufficiently aligned.

**T4 · Restored writers.** One Point per cohort. A had a pending payment in memory. After capture A committed P, destroyed the response socket, stopped the VM and announced the stop to B. This is a scripted handoff. B acquired generation two, retried P, rejected a changed amount and debited Q. The ghost challenge came after Q. All ghosts requested both P and a new one-cent debit. The host agent bound the new ID to the actual VM. Codes 403 and 409 in these records are application decisions. The denial count excludes timeouts and startup failures.

| Restores | Wave limit | Peak overlapping checks | Stale requests refused | Controller elapsed through verification |
| ---: | ---: | ---: | ---: | ---: |
| [1](evidence/a/px-b01/result.json) | 1 | 1 | 2 | 31.787 s |
| [8](evidence/a/px-b08/result.json) | 6 | 1 | 16 | 39.968 s |
| [32](evidence/a/px-b32/result.json) | 6 | 2 | 64 | 72.455 s |
| [100](evidence/a/px-b100/result.json) | 6 | 2 | 200 | 191.184 s |

Every final balance was 100,000 − 30,000 − 5,000 = 65,000. The 100 restorations were spread across waves. Elapsed time includes preparation and excludes final cleanup. These measurements establish neither a 100-client concurrency result nor a speedup over serial execution. Two additional one-ghost checks are recorded [before](evidence/judge/a.json) and [after](evidence/reinstalled/a.json) rebuilding the lab. A third [one-ghost run](evidence/packaged/a.json) and a [two-VM Python continuation](evidence/python/packaged.json) were executed from a clean copy of the packaged build.

**T5 · Full Boxd machine loss.** An operator deliberately removed the temporary primary while it led the three-member etcd cluster. On the [first attempt](evidence/failed/first-survivor.log), a leadership election produced HTTP 503. The standby exited. [C's read](evidence/failed/first-ledger.json) found P exactly once, balance 70,000. We preserved this failed trial.

A replacement member joined and became leader. A fresh account received P. B first proved it could not take over early. After controlled deletion, [a second election](evidence/provenance/second-election.jsonl) again caused HTTP 503. This time B retried the unavailable read, waited for the five-second lease to expire and compared the original account revision and absent lease in one transaction. It replayed P and completed Q. [C's observation](evidence/outer/host.json) matches [B's receipt](evidence/b/loss-retry-b/result.json).

B observed **8.277 s from its last observed pulse to verified completion**. This includes lease expiry. The provider removal command took 1.078 s on a different clock. We have one successful deletion after the fix and one failed attempt before it. We did not test site loss, a permanent network partition, or a third survivor failure. Boxd host placement is unknown.

## What did the question buy?

**T6 · Conditional benefit.** Each of three synthetic rule families had four predefined implementations. Sixteen clean receipts left two plausible. A trusted read-only function in the same process answered at most one question. A separate evaluator checked all candidates on the same 128 new inputs per case and all 12 affected row groups. The other 109 row groups stayed protected. The trials covered a rebate cap, an inclusive tier and a full refund boundary.

| Decision rule | Answerable cases | Six silent cases |
| --- | ---: | --- |
| [Unchanged v7 learner with a schema adapter](compare.mjs) | 0 correct, 16 incorrect, 8 abstained | 4 incorrect, 2 abstained |
| First matching implementation | 12/24 correct | Would guess |
| One discriminating quote | 24/24 correct | 6/6 abstained |

The v7 comparison was added after this study on Boxd. It uses an adapted input schema and the original learner with four supplied divisors. Its simple fee grammar cannot represent all three policies. The first-fit comparison is the more informative control. The model alone found no distinguishing input in its three attempts. Its improvement came from information supplied by the reference. Running four candidates provided a check against hidden outcomes. The experiment does not establish that four VMs were necessary to choose a rule.

[Qwen](questions.mjs) suggested 8,000, 50,001 and 10,000 cents respectively, one prompt per family. None separated the candidates. A deterministic [selector](contracts.mjs) picked a distinguishing input. The trial used 30 attempted quotes, 24 responses and 6 silences. The four VM outcomes per case were reused across comparisons. This gave 15,360 probe evaluations across 120 VMs. Separate inference cost, per-question latency and cost per correct repair were not measured. The results say nothing about general autonomous software repair.

## Provenance and failures

Our operator signed the [file inventory](manifest.json) with Ed25519. [Node](verify.mjs) checks the signature and the complete file set. Python independently recomputes content hashes and outcomes. A bundled public key only identifies the operator if its fingerprint is trusted separately. Neither the operator signature nor the JSON proves provider origin to an outside party. The evidence contains synthetic IDs and hashed Boxd identifiers. Operational keys and raw account records stay outside this distribution.

The 100-writer experiment preceded the addition of the repair handlers. [Original digests](evidence/provenance/ghost.sha256) and a [reverse patch](evidence/provenance/ghost-source.diff) document that difference. The study records source hashes before case generation. These timestamps and the evaluation protocol have no independent preregistration.

Development exposed a lease-ID encoding error, a reconnect timeout during an early partition drill, the first failed deletion, a guest image without both runtimes and a [UTF-8 receipt mismatch](evidence/failed/unicode.log). We corrected the encoding and recovery paths, used the pinned full Debian image with Node and Python, and standardized the compact JSON representation for the tested record types. Early plumbing pilots are excluded from the reported cohorts. Only selected failed logs were retained.

[Provider usage](evidence/provenance/usage.json) is a point-in-time report across all three labs. The provider may still settle rows marked incomplete. Scope checks matched the original inventory after cleanup. No live account access is required to review any result.

The ten deleted machines showed **USD 0.356494** in recorded usage at this check. The provider still listed 6 of the records as incomplete. This provisional total includes setup, pilots and reinstallation. It cannot be attributed to any individual repair strategy.
