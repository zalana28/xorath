# XØRATH 9.1 · The last safe switch

**We moved the payment port to a winning VM. Then we stopped it.**

[Replay the failover](https://zalana28.github.io/xorath/v9/recovery/) · [Watch the 90-second film](https://zalana28.github.io/xorath/v9/recovery/watch/) · [Open MP4](https://zalana28.github.io/xorath/v9/recovery/demo.mp4) · [Inspect the 20 trials](resurrection/drills/winter/plan.json) · [Read the lab report](resurrection/RECOVERY.md)

[![XØRATH stops VM 0 while VM 1 stands by, with writes still closed.](jury/recovery/poster.jpg)](https://zalana28.github.io/xorath/v9/recovery/watch/)

**Start with “Stop winner”.** In [winter-0](resurrection/drills/winter-0/events.jsonl), the broker confirmed VM 0 had stopped, moved the same port to VM 1 and authorized writes. A fresh client checked a $9.73 payment, its retry and a conflicting $9.74 request. Exactly one row was added. In a [separate run](resurrection/drills/locked/refusal.json) the writer died after export. The reserve was alive. The broker refused to switch twice because the reserve could be missing a payment.

| Recorded on one private [Boxd](https://boxd.sh/) host | Result |
| --- | --- |
| Stop the selected [Virtax](https://github.com/boxd-sh/virtax) VM before write permission | 5/5 recovered |
| Kill the broker | 5/5 recovered |
| Kill the controller | 5/5 recovered |
| Kill and restart etcd at a paused boundary | 5/5 recovered |
| [Early crash](resurrection/drills/early/events.jsonl) before the cohort file exists, outside the twenty | Restored from the saved Point |
| [Final inventory](resurrection/drills/inventory.txt) | No machines, disks, Points, networks or ports |

The [eight-VM comparison](https://zalana28.github.io/xorath/v9/) shows why the winner matters. We paused an importer with 64 pending SQLite rows, four bytes in a socket and a fee in another process. Virtax resumed that exact state in isolated guests. A disk restart got a different quote. A complete input log also worked. The original [60-second film](https://zalana28.github.io/xorath/v9/watch/) and [report](resurrection/REPORT.md) preserve that first experiment.

## Check it in one command

From a clean checkout on Linux or macOS with Node.js 24.24+ and Python 3.10–3.14, run

```sh
npm run judge:v9
```

Open `resurrection/index.html` in a browser after downloading the repo. Select any of the 16 VMs, step through the 12 crashes or compare the disk and replay controls. The JSON download is for exploration. The signed originals live under `resurrection/evidence/`.

No package install, cloud account or running database is needed. The command checks the operator signature, re-evaluates the candidates, reconstructs the incident from raw JSON in a [separate Python verifier](resurrection/verify.py), and repeats both replay controls in SQLite. The lab evidence is operator-recorded. Boxd has not attested to it.

## The one-cent test in the original eight-way run

A customer retried a $263.91 charge as $263.92. Two branches produced the **same 66 rows and $16,516.60 total**. Only one of the two refused the changed amount. Both the decision and the absence of a write matter.

| From the [same cut](resurrection/evidence/eight/cohort.json) | VM 3 | VM 4 |
| --- | --- | --- |
| Same tenant, reference and cents | 200 | 200 |
| Same tenant and reference, one cent more | 200 | **409** |
| Different tenant, same reference | 201 | 201 |
| Disposition | Rejected | Port 31415 |

The [validator](resurrection/decide.mjs) inspects observed decisions, writes and the ledger before and after each request. It never gets the strategy bits or an answer from a reference importer. It verifies the guest hooks and continuation identity. A tie goes to the lowest eligible branch index. A failed importer is isolated. If every candidate fails, the broker abstains.

## Why use a VM?

A second payment in the batch depends on a one-shot synthetic quote. The durable job has the input rows and a commitment to that quote. Its actual price and fee live across an importer, a socket and a second process.

| [Eight-strategy experiment](resurrection/REPORT.md) | Original receipts reproduced |
| --- | ---: |
| Cold boot a copy of the same Point disk, reload the inputs and request a new quote | 0 / 8 |
| Restore the live Virtax Point, including both processes | 8 / 8 retained the original quote |
| Give ordinary SQLite replay the original quote **after** the race | 8 / 8 |

The restarted job settled $163.76. Each restored VM continued with $781.90. A complete input log also works and is much cheaper to replay. Virtax helps when the application has no such log at the cut. A matching replay can reproduce a wrong decision too. Only the business checks authorize a winner.

## When a VM is the slower choice

A separate CSV test hit a real parser limit on row 1,000 of 1,000. In the restored guest the app checkpoint finished in **30 ms**, full transformed replay in **61 ms** and restart in **2.133 s**. Capturing and resuming a Virtax Point took **6.552 s**. The outputs matched. We kept the payment demo because its live quote is missing from the durable inputs. [Compare the methods and timing boundaries](resurrection/RECOVERY.md) or [replay the intervals](https://zalana28.github.io/xorath/v9/recovery/#csv).

## Original v9 recordings

| Recorded on Boxd | What survived |
| --- | --- |
| [Eight VMs](resurrection/evidence/eight/events.jsonl) | 12 controller kills, including the gaps between effects and journal acknowledgements. Nine commands from a live former controller refused. |
| [One failed importer and a slow candidate](resurrection/evidence/chaos/journal.json) | Two valid answers. VM 1 won over VM 3. All 12 cuts and nine stale commands repeated. |
| [Controller and broker killed together](resurrection/evidence/blackout/watchdog.json) | The port timed out. A fresh process recovered the exact decision at etcd revision 58. The watchdog completed in 2.658 s including the timeout. |
| [No valid candidate](resurrection/evidence/none/journal.json) | Zero publications, zero port moves. |

A [fresh HTTP client](resurrection/evidence/eight/independent-request.json) checked the winner after the race process exited. The winning VM accepted a new $9.73 payment, replayed the same request and refused $9.74. The ledger grew by one row. Only a separate operator command removed that VM after the receipts were exported.

## What changed during the hackathon

**New in 9.1.** A durable Point receipt, supervised recovery before candidate results exist, confirmed-stop reselection, a retained reserve and an irreversible write fence. The [new independent audit](resurrection/verify_drills.py) also checks the exported ledger. [Run the lab](resurrection/LAB.md) on a fresh host or examine the [finite state model](resurrection/model.py).

**New in v9.** a [live quote worker](resurrection/workload.py), [retryable publication and writable service](resurrection/vmfork.py), [restartable controller](resurrection/controller.mjs), [serialized broker](resurrection/broker.mjs), [etcd journal](resurrection/journal.mjs), [Virtax lifecycle](resurrection/virtax.mjs), [process-group crash drill](resurrection/blackout.mjs), controls, verifier and fresh lab evidence.

**Carried forward.** The cooperative Python barrier design, v8 lab installer and v7 guest-service transport. [Previous editions and v8.0.0 backup](V8.md).

This is a cooperative, single-host experiment with synthetic payments. The broker and local journal are trusted. Recovery starts after the ready Point is recorded. A writer can become unavailable after admission. Existing TCP sessions do not migrate. The replay uses operator-signed evidence. The lab does not survive host loss.

## License

Original XØRATH code is available under the [MIT license](LICENSE). Third-party assets and dependencies keep their respective terms, including the [Public Sans font license](immortal/OFL.txt).
