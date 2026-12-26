# XØRATH 9.2 · The $76.06 checkout

**Two price feeds are blocking PostgreSQL. Both show the same SQL. Which one would you cancel?**

[**Try the four cases**](https://zalana28.github.io/xorath/) · [Watch 90 seconds](https://zalana28.github.io/xorath/postgres/watch/) · [Download MP4](https://zalana28.github.io/xorath/postgres/demo.mp4) · [Inspect all 128 outcomes](postgres/results.csv) · [Verify offline](#verify-offline)

[![A checkout for $76.06 and a choice between two blocked price feeds. Watch XØRATH 9.2 on Boxd with Virtax.](jury/postgres/poster.jpg)](https://zalana28.github.io/xorath/postgres/watch/)

A ranking worker has 20,000 uncommitted results. Two price feeds have staged invisible adjustments and are waiting for the same lock. A shopper and a checkout are stuck behind them. The catalog says **$76.31**. The customer was promised **$76.06**.

**Try this in 30 seconds.** Open [the replay](https://zalana28.github.io/xorath/#prices). Keep both feeds and commit in Case 1. The checkout is one cent short. Cancel B and roll back instead. The price matches, but all 20,000 rankings disappear. Now commit. Switch to Case 2 with that same choice. Then ask XØRATH to find a safe VM in Case 4.

## Why the VM matters

The question is what these **already waiting clients** will receive. Restarting PostgreSQL loses their connections. Replaying the inputs on a fresh database can reproduce final rows while answering a different question.

1. **[Boxd](https://boxd.sh/)** provided the private, nested-KVM lab where PostgreSQL 17.12, the worker and the four other clients ran together. The site replays saved lab records and needs no account.
2. **[Virtax](https://github.com/boxd-sh/virtax)** captured a live Point. Each of eight isolated guests resumed the same five sessions, open transactions, lock waits and local socket identifiers. Compare the [source](postgres/evidence/qp1/source.json) and [VM 3 before intervention](postgres/evidence/qp1/arm3-before.json).
3. **[XØRATH](postgres/src/price/rule.mjs)** tried four feed choices with either commit or rollback. Its selector checks the original client replies, order, schema, rankings and session identity. It sees neither the hidden changes nor strategy names. Only one passing candidate permits a selection. A separate client retried the order in each selected guest.

<details>
<summary><b>Reveal the four decisions and inspect the underlying receipts</b></summary>

The visible SQL and blocking relationships match across cases. Process IDs, times and hidden adjustments can differ. Each row below links to the recorded decision.

| Case | Feed A | Feed B | Safe response | Retry |
| --- | ---: | ---: | --- | --- |
| [01](postgres/evidence/qp1/decision.json) | −25¢ | −1¢ | Cancel B, commit · VM 3 | 1 order |
| [02](postgres/evidence/qp2/decision.json) | −1¢ | −25¢ | Cancel A, commit · VM 0 | 1 order |
| [03](postgres/evidence/qp3/decision.json) | −20¢ | −5¢ | Keep both, commit · VM 5 | 1 order |
| [04](postgres/evidence/qp4/decision.json) | −24¢ | −2¢ | Abstain · no safe VM | No retry |

In Case 1, compare the [one-cent miss](postgres/evidence/qp1/arm7.txt), [correct price with lost rankings](postgres/evidence/qp1/arm4.txt) and [passing checkout](postgres/evidence/qp1/arm3.txt). All four source queues were rechecked after rehearsal. No price decision was applied to the source.

</details>

## A second test catches a schema change

In [six migration incidents](https://zalana28.github.io/xorath/#migration), an early commit keeps the order and all rankings but admits two unintended columns. Cancelling both migrations was the only passing response in each set of eight. We separately tried applying the result to the original VM. A [matching queue](postgres/evidence/qa4/guard.json) allowed the action. A [changed waiter](postgres/evidence/qa5/guard.json) stopped it. This check and the action are separate operations, leaving a race.

### What did eight rehearsals cost in time?

| Migration workload | Virtax Point | SQL replay | Binary checkpoint |
| --- | ---: | ---: | ---: |
| [20,000 products](postgres/evidence/qb1/trials.json) | 12.600 s | 42.231 s | 35.183 s |
| [300,000 products](postgres/evidence/qb2/trials.json) | **21.191 s** | 114.681 s | 57.338 s |

At 300,000 products, SQL replay took **5.41×** the Virtax time and binary restore took **2.71×**. Both controls recovered the expected data on new sessions. Each cell is one measured eight-guest batch on the same Boxd host, including startup. Point time includes capture and source shutdown. Cold controls received the prepared input disk for free. [Compare the timing boundaries](https://zalana28.github.io/xorath/#compare).

These are **migration timings**. The price challenge has no paired speed claim. A [separate CRIU control](postgres/evidence/ipc.json) restored one PostgreSQL process tree with private IPC. We did not measure eight concurrent CRIU restores. In an earlier [CSV test](resurrection/RECOVERY.md), an application checkpoint was faster than a VM.

## Verify offline

From this checkout with Python 3.10+ and Node.js 24.24+, run the following command. It needs no credentials, cloud calls or package installation.

```sh
bash scripts/judge-v92.sh
```

The audit checks the inventory, raw transcripts and recorded results, challenges the selector, runs negative tests and rebuilds the self-contained [replay](postgres/index.html) byte for byte. Open that file locally for the full interactive experience. The 128 rows comprise **32 price branches + 48 migration branches + 48 timed branches**. Single-action controls and [excluded pilots](postgres/pilots/README.md) are counted separately.

[Evidence map](postgres/VERIFYING.md) · [Reproduce on a private Boxd lab](postgres/REPRODUCE.md) · [Indonesian report](postgres/HASIL.md) · [English captions](jury/postgres/en.vtt)

**Scope.** Synthetic fixtures, a cooperative worker and local clients inside one guest per branch. External TCP sessions, payments and host-loss recovery are outside this experiment. These are operator records with consistency checks, without independent attestation from Boxd.

## Previous experiments

- [v9.1 tagged backup](https://github.com/zalana28/xorath/tree/v9.1.0) · [Failover lab](https://zalana28.github.io/xorath/v9/recovery/) · [Film](https://zalana28.github.io/xorath/v9/recovery/watch/) · [Recovery evidence and verifier](V9.1.md)
- [v9 payment replay](https://zalana28.github.io/xorath/v9/) · [v8 archive](V8.md) · [v8 replay](https://zalana28.github.io/xorath/v8/)

Original XØRATH code is under [MIT](LICENSE). Third-party assets and dependencies retain their licenses, including [Public Sans](postgres/viewer/OFL.txt). The film uses synthetic English narration, original music and captures of the recorded replay.
