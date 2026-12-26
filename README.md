# XØRATH v9 · RESURRECTION

**Kill the controller after it picks a winner. Can that VM still take the next payment?**

We paused a two-process Python importer with 64 uncommitted SQLite rows, four bytes waiting in a Unix socket and a fee still inside a quote worker. One [Virtax](https://github.com/boxd-sh/virtax) Point resumed in eight separate VMs on a private [Boxd](https://boxd.sh/) host. Only VM 4 earned the original port.

**[Try the interactive demo](https://zalana28.github.io/xorath/v9/)** · **[Watch the 60-second film](https://zalana28.github.io/xorath/v9/watch/)** · [Open MP4](https://zalana28.github.io/xorath/v9/demo.mp4) · [Inspect the crash log](resurrection/evidence/eight/events.jsonl) · [Repeat the Boxd lab](resurrection/LAB.md) · [Read the field notes](resurrection/REPORT.md)

[![Two VMs finish with identical ledgers. One accepts a changed amount, the other refuses it.](resurrection/decision.png)](https://zalana28.github.io/xorath/v9/watch/)

## Check it in one command

From a clean checkout on Linux or macOS with Node.js 24.24+ and Python 3.10+, run

```sh
npm run judge:v9
```

Open `resurrection/index.html` in a browser after downloading the repo. Select any of the 16 VMs, step through the 12 crashes or compare the disk and replay controls. The JSON download is for exploration. The signed originals live under `resurrection/evidence/`.

No package install, cloud account or running database is needed. The command checks the operator signature, re-evaluates the candidates, reconstructs the incident from raw JSON in a [separate Python verifier](resurrection/verify.py), and repeats both replay controls in SQLite. The lab evidence is operator-recorded. Boxd has not attested to it.

## The one-cent test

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

## Kill it, then use it

| Recorded on Boxd | What survived |
| --- | --- |
| [Eight VMs](resurrection/evidence/eight/events.jsonl) | 12 controller kills, including the gaps between effects and journal acknowledgements. Nine commands from a live former controller refused. |
| [One failed importer and a slow candidate](resurrection/evidence/chaos/journal.json) | Two valid answers. VM 1 won over VM 3. All 12 cuts and nine stale commands repeated. |
| [Controller and broker killed together](resurrection/evidence/blackout/watchdog.json) | The port timed out. A fresh process recovered the exact decision at etcd revision 58. The watchdog completed in 2.658 s including the timeout. |
| [No valid candidate](resurrection/evidence/none/journal.json) | Zero publications, zero port moves. |

A [fresh HTTP client](resurrection/evidence/eight/independent-request.json) checked the winner after the race process exited. The winning VM accepted a new $9.73 payment, replayed the same request and refused $9.74. The ledger grew by one row. Only a separate operator command removed that VM after the receipts were exported.

## What changed during the hackathon

**New in v9** — a [live quote worker](resurrection/workload.py), [retryable publication and writable service](resurrection/vmfork.py), [restartable controller](resurrection/controller.mjs), [serialized broker](resurrection/broker.mjs), [etcd journal](resurrection/journal.mjs), [Virtax lifecycle](resurrection/virtax.mjs), [process-group crash drill](resurrection/blackout.mjs), controls, verifier and fresh lab evidence.

**Carried forward** — the cooperative Python barrier design, v8 lab installer and v7 guest-service transport. The [v8 interactive demo](https://zalana28.github.io/xorath/v8/), [v8 README](V8.md), [v8.0.0 release](https://github.com/zalana28/xorath/releases/tag/v8.0.0), signed PARADOX archive and its 100 restored writers remain separate. Run `node paradox/verify.mjs` to check those earlier results.

This is a synthetic, cooperative lab on one physical failure domain. Recovery starts after the cohort has been saved. The broker and local etcd endpoint are trusted. Existing TCP sessions do not migrate. Requests can fail during handoff. [See the boundaries and exact timings.](resurrection/REPORT.md)
