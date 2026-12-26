# The last safe switch

The public [recovery demo](https://zalana28.github.io/xorath/v9/recovery/) replays operator recordings from one private Boxd machine in Frankfurt. Its buttons cannot reach the lab. The synthetic payments exercise a safety boundary. If a writer can already accept new data, another machine restored from the original Point may be missing a charge.

## Read a handoff in under a minute

Open [winter-0](drills/winter-0/events.jsonl). VM 0 and VM 1 passed the same business checks. VM 2 accepted a changed amount. VM 3 stopped. The results arrived at different times, but the lowest valid index won. The revision numbers below belong to this recording only.

| etcd revision | Evidence |
| --- | --- |
| 27 | The original port points to VM 0. Its HTTP handler refuses payment writes. |
| 28 | VM 1 is still a live reserve. Other machines have been pruned. |
| 29 | Virtax reports VM 0 stopped. Its ID goes into the journal. The broker recomputes eligibility and picks VM 1. |
| 32 | Port 31415 reaches VM 1. |
| 34 | The broker commits permission to write for VM 1 before enabling the guest handler. |
| 35 | The full 67-row ledger and its digest are in etcd, outside the guest. |
| 36 | A retry returns 200, a conflicting amount returns 409 and a [separate client](drills/winter-0/independent-request.json) checks the same result. |

Two different failure paths matter. An unavailable API, timeout or unknown guest state is insufficient proof of a stop. The broker waits for a confirmed stopped machine. At or after admission the broker refuses a switch even if it never received the write acknowledgement. In [the negative control](drills/locked/refusal.json), the admitted writer was stopped after export and the standby was running. The initial process and its successor both refused replacement. All 67 rows stayed in the journal. Service availability was lost. There is no claim that the old writer can be safely replaced after admission.

## What ran

| Target | Result | What was interrupted |
| --- | ---: | --- |
| Winner | 5/5 | Confirmed VM stop before publication, after publication, after routing or after pruning |
| Broker | 5/5 | The broker killed its own process at a selected boundary. The supervisor started a fresh process. |
| Controller | 5/5 | The broker killed the child controller, including between a route and its acknowledgement. |
| etcd | 5/5 | The harness paused the broker, killed its dedicated etcd child, restarted it from the same directory and released the broker. |

The [plan](drills/winter/plan.json) was written before testing. Five cuts per target were drawn randomly without replacement until the choices were exhausted, then refilled. All 20 outcomes are saved, including the durations of image setup and verification. Each report has a separate directory of raw receipts. This is a small, stratified test on one host. It does not estimate a production reliability rate. The etcd test checks a restart at a paused boundary, not requests in flight during a live outage.

Additional runs are outside the twenty. [Early loss](drills/early/watch.jsonl) kills the broker after a disk-only control but before the candidate file exists. The supervisor uses the saved Point, checks the original port and removes only the tagged, partially created resources. One guest, one disk and one network were removed in this run. Recovery starts when the ready Point and its reconstruction parameters are committed to etcd. Before that, the operator must start again. Watchdog retries are bounded. The supervisor itself and its host remain trusted.

The four v9 workloads ran again with the new code. [Classic](drills/classic/events.jsonl) and [difficult](drills/difficult/events.jsonl) each recorded 12 controller kills and nine stale commands refused. [Outage](drills/outage/watchdog.json) killed controller and broker together. [Empty](drills/empty/journal.json) published nothing. The original recordings in the [v9 report](REPORT.md) have different random inputs and VM indices. [Final inventory](drills/inventory.txt) was empty before the disposable host was deleted.

## When a VM loses

[The csvkit field-size incident](https://github.com/wireservice/csvkit/issues/812) motivated this test. We generated a fresh CSV. The last of 1,000 records contained a 160,000-character field. On Linux, csvsql 2.1.0 rejected it in [five attempts](drills/import/upstream.jsonl). Raising the parser limit to 262,144 fixed the import. This is a documented parser limit. The original reporter's file was not available.

The [separate benchmark](import_job.py) uses the same Python parser limit, a compression worker, a Unix socket and SQLite. It captures one Point at the exception with 999 pending records, installs one repair file and resumes one branch. The restored worker finishes with its original PID. All completed paths produced the same ordered output digest. [Read the raw guest timings](drills/import/result.json).

| Path | One observed interval | Scope |
| --- | ---: | --- |
| Full restart | 2.133 s | Reopen input and recompute all transformed rows |
| Full transformed log | 61.2 ms | Read saved transformations, rebuild SQL and retry the last record |
| App checkpoint | 30.2 ms | Reopen a prepared database, seek and finish |
| Linux fork | Diagnostic | The child uses the same worker and sees the same file inode. The parent completes the import. No concurrent SQLite writers. |
| CRIU 3.16.1 | Inconclusive | On the outer Linux host, dump initialization failed at vDSO detection. Restore was never reached. |
| Virtax Point | 6.552 s | 0.772 s capture plus 5.780 s stop, restore, inject the repair, finish and return a receipt |

The first three timings are inside the same restored 1 vCPU guest. They omit input generation and Python startup. Replay and checkpoint presuppose saved state. The reference records preparation times and sizes separately. The VM interval is measured at the controller and includes provider operations. The file and worker identity checks are diagnostics, not independent speed results. The [outer Linux controls](drills/import/linux.jsonl) are separate. No VM speedup was established. The eight-repair CSV experiment was dropped at the feasibility gate. Use an application checkpoint for this example. The payment case highlights a different question, preserving a quote that the durable input omits.

## Reproduce

From the repository root on Linux or macOS with Node 24.24+ and Python 3.10–3.14, run the offline checks. The first includes all the following evidence and test suites. The last two isolate individual checks.

```sh
npm run judge:v9
python3 -B resurrection/verify_drills.py
python3 -B resurrection/model.py
```

The [finite model](model.py) covers two valid machines, a durable owner fence and sequential transitions. It visits 118 states and 373 edges including loss of acknowledgement, admission, stop, selection, stale commands and export. It assumes atomic journal updates and collapses generations into current or stale. It checks safety in that model. The provider implementation is tested separately. [The tests](tests/test_recovery.py) also tamper with receipts, epochs, evidence of death and ledger values.

To run a new paid 20-trial campaign, review the [lab prerequisites](LAB.md) first. The following command creates a new private 8 vCPU Boxd host with a 90-minute deletion timer. It provisions Virtax, runs the campaign, downloads the evidence, verifies the transport checksum, audits it locally and removes its own host. If export fails it prints the private directory and leaves the original TTL intact for recovery. Retain the private directory. The bundled recordings were collected in stages using these same lab components.

```sh
cd resurrection
bash lab/drill.sh --new-private-lab
```

For a manual lab following LAB.md, use `bash lab/live.sh watch fresh 4 chaos normal`. The [watchdog](watch.mjs) restarts only its own job. [A user service template](lab/watch.service) can restart a failed watchdog in the inner lab. Use a new run name, one lab job at a time. Configure XR_CPUS (1–8), XR_GIB (1–16) and XR_BRANCH_MS (1–3,600,000) in the inner shell before starting a job. The default is 1 CPU, 1 GiB, 30 seconds. The operator must fit the aggregate cohort to the host.

For the CSV controls, install csvkit 2.1.0 into a private environment on the outer Linux host, run `python3 reproduce.py`, then run `python3 linux_controls.py` in a dedicated lab with CRIU on PATH and permission to checkpoint its own child. Copy import_job.py beside linux_controls.py. In a provisioned inner lab with the environment loaded, run `XR_BRANCH_MS=120000 node benchmark.mjs` from the resurrection directory. It uses one tagged Point, saves the result in runs/import-* and releases its resources. The CLI reproduction and the generic import benchmark are distinct programs.

## Evidence boundary

The 9.1 build uses a fresh per-build signing key. The previous issuer, signed manifest and signature are retained in [original](original/). The verifier checks the old signature, pinned issuer hash and original evidence, film and offline replay against the old file hashes. The new manifest covers the new code, tests, operator recordings and standalone assets listed there. The historical source is available at [70a682c](https://github.com/zalana28/xorath/tree/70a682ce089c1f53b1c86b1cbedb42ddbc0d2c9e). These signatures help detect changes against a trusted checkout. They are operator records, without independent attestation from Boxd or Virtax.

A single trusted broker serializes provider calls. The app cooperates at one barrier. Egress is denied on each guest network. The lab uses synthetic payments and one test client. The exported ledger covers the demonstrated charge, not arbitrary later client traffic. A process can fail in the window between a guest write and the external export. During that window the broker keeps the admission fence and refuses a stale replacement. Connections can drop. Whole-host loss and continuous availability are outside this experiment.
