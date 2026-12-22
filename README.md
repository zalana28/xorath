# XØRATH v8.0 PARADOX

**One Python call. Eight virtual machines. One port.**

A Python importer has written 64 uncommitted rows to SQLite. Its file cursor sits halfway through the UTF-8 bytes of the “é” in “café”. We capture the whole machine there. Eight independent copies return from the same call, each with a different index. Which one should serve the next request?

[Watch the 2:17 demo](jury/paradox.mp4) · [Read the Python example](paradox/vmfork/example.py) · [Inspect the Boxd results](paradox/REPORT.md) · [Run the lab](paradox/LAB.md)

[![Eight running Python continuations from the same Virtax Point. VM 4 won the original port.](jury/paradox.png)](jury/paradox.mp4)

## Verify it in one command

Use Node.js 24.24 or later and Python 3.10 or later. No account, network, package install or running database is needed for this check.

```sh
node paradox/judge.mjs
```

Open the HTML path printed at the end. The judge command checks the operator signature, verifies recorded results in two languages and writes a standalone replay. Choose **vmfork()** to inspect the winner, then select a rejected branch. Choose **Ghost writers** and open restore 42. It tried a brand-new payment ID as well as a duplicate.

## The experiment

```python
from vmfork import vmfork, win

# Inside the prepared guest, with its import already in progress
i = vmfork(8)
win(import_payments(plans[i]))
```

This sketch shows the application interface. The [runnable importer](paradox/vmfork/example.py) tests eight combinations of tenant scoping, payload comparison and retry handling. The [controller](paradox/vmfork/race.mjs) checks every row and decision independently. An ambiguous result stops publication.

1. **Capture.** The Python thread parks. The controller drains the listener, takes a [Virtax](https://github.com/boxd-sh/virtax) Point and stops the source.
2. **Resume.** Each clone gets a separate boot disk and network. A guest-service hook observes the restore. The controller assigns a fresh seed and exactly one index. The Python thread continues with its open file, partial line, stack and transaction.
3. **Publish.** One proposal matches all five decisions and all 66 rows. A conditional etcd write reserves ownership. Virtax points the original port at the winner. We remove the losing VMs and read the winning ledger through that port over a new HTTP connection.

The same control sample from an intentionally cloned random generator appeared in every branch. The reseeded generator produced eight different samples. [See the original records.](paradox/evidence/python/eight.json)

## What can an old writer still do?

In a separate experiment, a payment commits and its HTTP response disappears. Writer B takes over. We restore writer A **100 times from one Point**. Each copy retries P and asks for a fresh debit. A deduplication table alone would miss the second request.

| Boxd experiment | Observed outcome |
| --- | --- |
| [100 restored writers](paradox/evidence/a/px-b100/result.json) | **200 explicit refusals**, zero stale debits. Up to six VM restores per wave. Two concurrent ownership checks at peak. |
| [Loss of a primary](paradox/evidence/outer/host.json) | A first attempt stopped on HTTP 503. After a fix, B recovered through a second election. C confirmed a balance of 65,000 cents. |
| [One distinguishing question](paradox/REPORT.md#what-did-the-question-buy) | A symbolic selector resolved 24/24 cases with a trusted quote, versus 12/24 for first fit. Six abstentions. Qwen alone found 0/3 distinguishing inputs. |

## What we built during the hackathon

**New in v8** — the Python continuation API, Virtax port handoff, three-member journal, restored-writer workload, fault drills, bounded repair study, verification tools and offline replay in [paradox/](paradox/).

**Reused from earlier XØRATH editions** — the [Virtax lifecycle helper](immortal/infra.mjs), [guest recorder](immortal/recorder/), model loader and visual assets. The earlier receipt learner runs unchanged as a comparison. The v8 results use fresh lab runs. Earlier metrics are excluded. The [v7 documentation and earlier editions](https://github.com/zalana28/xorath/tree/v7.0.0) remain available separately.

## Boundaries

This is a cooperative research prototype using synthetic workloads on private Boxd machines in Frankfurt. The application must cooperate at a safe point. Existing TCP sessions do not migrate. The winner reservation and port change are separate operations. We tested controlled failures. Physical site loss remains untested. Evidence is signed by the operator. Boxd has not attested to it. The [field report](paradox/REPORT.md) includes failed attempts, timings and the limits of each claim.
