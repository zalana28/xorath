# XØRATH v8.0 PARADOX · `vmfork()`

**One Python call. Eight virtual machines. One port.**

`vmfork(8)` pauses a Python payment importer halfway through the “é” in “café”, with **64 uncommitted SQLite inserts**. Eight VMs resume from the same [Virtax](https://github.com/boxd-sh/virtax) Point. Each returns from the same call with a different index. Only one gets the original TCP port.

**[Try the eight branches](https://zalana28.github.io/xorath/)** · **[Watch the 2:17 demo](https://zalana28.github.io/xorath/paradox/)** · [Inspect the replay](https://zalana28.github.io/xorath/replay/) · [Read the field report](paradox/REPORT.md)

[![One Virtax Point fans out to eight VM branches. VM 4 earns port 31415. Open the interactive comparison.](jury/paradox/vmfork.png)](https://zalana28.github.io/xorath/)

## Two VMs wrote 66 rows. Why did only one win?

[VM 4](https://zalana28.github.io/xorath/replay/#forks-4) and [VM 5](https://zalana28.github.io/xorath/replay/#forks-5) finished with the same row count. A customer reused a payment reference with a different amount. One branch caught the conflict. The other silently accepted it as a retry.

| From the same Python frame | VM 4 | VM 5 |
| --- | --- | --- |
| Exact retry | 200 · Replay | 200 · Replay |
| **Changed amount** | **409 · Conflict** | **200 · Replay** |
| Same reference, different tenant | 201 · Insert | 201 · Insert |
| Final rows | 66 | 66 |
| Controller decision | Served on port 31415 | Rejected |

The controller compared all five decisions and every row before moving the original Virtax port. A fresh HTTP request returned the winning ledger after the seven other VMs had been removed. [Inspect the eight recorded continuations.](paradox/evidence/python/eight.json)

## How `vmfork()` works

```python
from vmfork import vmfork, win

# Simplified interface inside a prepared guest
i = vmfork(8)
win(import_payments(plans[i]))
```

The [runnable importer](paradox/vmfork/example.py) tests eight combinations of tenant scoping, amount comparison and deduplication. The [Python helper](paradox/vmfork/vmfork.py) parks the calling thread. The [controller](paradox/vmfork/race.mjs) publishes a result only when exactly one proposal qualifies.

1. **Capture.** Drain the listener, capture the running machine as a Virtax Point and stop the source.
2. **Resume.** Each VM gets a separate boot disk and network. A guest-service hook observes the restore. The controller supplies one index and a fresh seed. Python continues with its file cursor, partial line, stack and open transaction.
3. **Publish.** The controller reserves ownership in etcd and calls the Virtax port API. The winning VM serves new connections. The lab verifies the response, then cleans up.

The control generator produced the same random sample in all eight VMs. Reseeding produced eight different samples. See the [two-VM pilot](paradox/evidence/python/two.json) and [packaged rerun](paradox/evidence/python/packaged.json) for separate runs with different winners.

## Verify locally

With Node.js 24.24+ and Python 3.10+, run the following command from the repository root. It works offline without an account, package install or running database.

```sh
node paradox/judge.mjs
```

Open the printed HTML path and choose **vmfork()**. The command checks the operator signature, verifies the recorded results in Node and Python, and exports a standalone replay.

For a fresh run, follow the [Boxd lab guide](paradox/LAB.md). The packaged installer and two live checks took **5 minutes 35 seconds** once three private machines were available. That is [one recorded run](paradox/evidence/provenance/packaged.json). Live runs incur infrastructure charges.

## Beyond the fork · 100 Ghost Writers

In a separate experiment, a payment commits and its HTTP response disappears. Writer B takes over. We restore writer A **100 times from one Point**. Each copy retries P and asks for a fresh debit. A deduplication table alone would miss the second request.

| Boxd experiment | Observed outcome |
| --- | --- |
| [100 restored writers](https://zalana28.github.io/xorath/replay/#ghosts) | **200 explicit refusals**, zero stale debits. Up to six VM restores per wave. Two concurrent ownership checks at peak. |
| [Loss of a primary](paradox/evidence/outer/host.json) | A first attempt stopped on HTTP 503. After a fix, B recovered through a second election. C confirmed a balance of 65,000 cents. |
| [One distinguishing question](paradox/REPORT.md#what-did-the-question-buy) | A symbolic selector resolved 24/24 cases with a trusted quote, versus 12/24 for first fit. Six abstentions. Qwen alone found 0/3 distinguishing inputs. |

## What we built during the hackathon

**New in v8** — the Python continuation API, Virtax port handoff, three-member journal, restored-writer workload, fault drills, bounded repair study, verification tools and offline replay in [paradox/](paradox/).

**Reused from earlier XØRATH editions** — the [Virtax lifecycle helper](immortal/infra.mjs), [guest recorder](immortal/recorder/), model loader and visual assets. The earlier receipt learner runs unchanged as a comparison. The v8 results use fresh lab runs. Earlier metrics are excluded. The [v7 documentation and earlier editions](https://github.com/zalana28/xorath/tree/v7.0.0) remain available separately.

## Limits

This is a cooperative research prototype using synthetic workloads on private Boxd machines in Frankfurt. The application must cooperate at a safe point. Existing TCP sessions do not migrate. The winner reservation and port change are separate operations. We tested controlled failures. Physical site loss remains untested. Evidence is signed by the operator. Boxd has not attested to it. The [field report](paradox/REPORT.md) includes failed attempts, timings and the limits of each claim.

## Previous editions

[The Last Writer v7](https://zalana28.github.io/xorath/last-writer/) · [IMMORTAL v7](https://zalana28.github.io/xorath/immortal/) · [PHOENIX v6](https://zalana28.github.io/xorath/phoenix/) · [Multiverse v5](https://zalana28.github.io/xorath/multiverse/) · [Debugger v4](debugger/) · [Forkline v3.1](https://zalana28.github.io/xorath/forkline/) · [All releases](https://github.com/zalana28/xorath/releases)
