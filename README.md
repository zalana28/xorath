# XØRATH 9.3 · Five crashes. One order.

**Two buyers are waiting. Three discounts are stuck behind the same PostgreSQL lock. Can you honor a $76.06 quote exactly once, even if the controller dies after the sale?**

[**Kill the controller**](https://zalana28.github.io/xorath/) · [**Watch 80 seconds**](https://zalana28.github.io/xorath/checkout/watch/) · [Jump to crash five](https://zalana28.github.io/xorath/checkout/watch/#crash-5) · [Download MP4](https://zalana28.github.io/xorath/checkout/demo.mp4) · [Verify offline](#verify-offline)

**Try it in 20 seconds.** Press **Play all five** in the [replay](https://zalana28.github.io/xorath/). Watch the order count when the fifth controller dies. Choose **Test the retry**, then **Try $76.07**. Compare the [actual HTTP replies](checkout/evidence/qprod2/external.json). No account or lab costs. The replay compresses the recorded run and labels each failure with its original elapsed time.

[Explore eight discount combinations](https://zalana28.github.io/xorath/#lab) · [Read all 88 outcomes](checkout/RESULTS.md) · [Follow the five crashes](checkout/evidence/qprod2/events.jsonl) · [Run on Boxd](checkout/LAB.md)

## Start with the last order

1. [Six live sessions](checkout/evidence/qprod2/source.json) share one inventory row. A worker holds the lock. Two price feeds and a coupon wait ahead of both buyers. The catalog price is $76.31. Discounts stop at $76.01.
2. [Boxd](https://boxd.sh/) provides the private 8-vCPU lab with nested KVM. [Virtax](https://github.com/boxd-sh/virtax) captures a Point of the running guest, including the database and its waiting clients. The source stops. Eight guests resume that Point with separate disks and networks. Each tries one subset of discounts.
3. [Keeping everything](checkout/evidence/qprod2/vm2.txt) sells for $76.01. [Keeping only B](checkout/evidence/qprod2/retry.txt) honors the quote. Both produce one order and zero remaining units. Counting rows would miss the difference.
4. We stop the winning VM. Its [replacement](checkout/evidence/qprod2/replacement.txt) must reproduce the result from the same Point. The broker then consumes the unit and records the writer and order in one conditional etcd update. The controller dies before it receives confirmation.
5. [The customer gets HTTP 201](checkout/evidence/qprod2/external.json). A retry returns the same order with 200. A changed amount and a rival buyer each get 409. Even after the admitted VM stops, [the ledger](checkout/evidence/qprod2/final.json) still names one writer.

## What we built during the hackathon

**New in v9.3** · A [six-session PostgreSQL checkout](checkout/src/xq.sh), a [shuffled test deck](checkout/src/deck.mjs), a [selector](checkout/src/decide.mjs) that receives the quote and SQL evidence without intervention labels, a [replaceable controller](checkout/src/controller.mjs), a [broker](checkout/src/run.mjs) with an external HTTP client, and an [independent Python audit](checkout/audit.py). This release also adds repeated migration timings, concurrent native restores and a check of how much one branch can predict.

**Reused** · The [v9.2 Virtax guest launcher](postgres/src/lab.mjs), [v9.1 journal](resurrection/journal.mjs) and [private lab installer](resurrection/lab/provision.sh). Earlier experiments and their evidence stay intact. The [archived interactive replay](https://zalana28.github.io/xorath/postgres/) and [previous film](https://zalana28.github.io/xorath/postgres/watch/) show the [v9.2 five-session checkout](V9.2.md). [Tagged backup](https://github.com/zalana28/xorath/tree/v9.2.0).

## Eight cases, five sales

The [recorded cases](checkout/RESULTS.md) have six unique selections. Five commit. In [case 3](checkout/evidence/qprod3/events.jsonl), the quote changes from $76.06 to $76.07 and back. Revision 41 is stale at revision 43. The write fails even though the price matches again. [Case 1](checkout/evidence/qprod1/choice.json) has no safe choice. [Case 4](checkout/evidence/qprod4/choice.json) has two. Both abstain.

| Test | What the records show |
| --- | --- |
| Original clients | All 64 evaluated branches match the recorded session graph, open transactions and local socket identifiers before intervention. Additional replacement attempts are recorded separately. |
| Controller recovery | Eight actual SIGKILLs across two runs, including capture, partial collection, selection, validation and an unacknowledged final state. The broker rejected all 56 stale commands, including eight with a forged newer epoch. |
| Lost VM | Interrupted branches are rebuilt from the Point. An admitted writer cannot be replaced. The committed receipt survives writer loss. |
| Real work | The eight controlled cases hold the lock with a 28-second sleep. [Three additional cuts](checkout/evidence/qcpu3/source.json) use a live [320,000-input text ranking query](checkout/src/workload.sql) with no sleep or release command. All 24 branches passed. |
| SQL failure | In a separate two-row [deadlock drill](checkout/evidence/qprod2/deadlock.json), PostgreSQL returned 40P01. A retry after rollback left both counters at two. |

### Could one observation tell us the answer?

In [v9.2](checkout/prior.py), the receipt exposed both adjustments. One branch predicted all four decisions and all 28 remaining prices. In this checkout the private amounts stay in temporary tables. A fixed subset can produce the same capped receipt in cases that require different decisions.

The [baseline](checkout/baseline.py) grants the best answer in hindsight for each observed price. Even the best single fixed intervention identifies only **5 of 8** choices or abstentions. Two fixed observations can distinguish all eight examples. Across all 24,389 allowed discount triples, three single-discount prices suffice to reconstruct the arithmetic. This last calculation is a model, separate from the Boxd measurements.

Why run all eight? Each branch directly observes both waiting clients, the original transaction that wrote 20,000 rankings, and the remaining stock under one intervention. A price model alone cannot certify those outcomes. The eight examples are designed tests. The broker knows the deal, and the selector is blinded by its input interface. The baseline excludes timing, IDs and access to the fixture generator's private inputs.

## Measured separately · migration rehearsal

Each time below covers a batch of **eight guests** on a new catalog. Five private Boxd hosts ran ten matched trials per size in randomized order. All 480 SQL transcripts passed. The 160 resumed guests retained the source state. The 320 cold guests rebuilt it with new sessions. Virtax time includes Point capture and stopping the source.

| Products | Virtax median [min–max] | Cold SQL | Cold binary | Paired speedup vs SQL / binary |
| ---: | ---: | ---: | ---: | ---: |
| 20,000 | 13.43 s [12.16–17.23] | 42.66 s [39.82–48.18] | 38.53 s [36.15–39.51] | 3.21× / 2.84× |
| 300,000 | 22.34 s [21.74–25.86] | 114.83 s [109.48–125.09] | 56.29 s [51.48–66.93] | **5.15× / 2.52×** |

Ratios are medians of ten within-trial ratios. At 300,000 products the median controller busy share and sampled peak memory were 84.8% and 3.36 GiB for Virtax, 98.7% and 6.30 GiB for SQL, and 97.9% and 4.63 GiB for binary restore. [All 60 batches](checkout/bench/batches.csv) · [Measurement boundaries](checkout/bench/README.md) · [Raw transcripts](checkout/evidence/benchmark.tar.gz).

**Native CRIU also worked.** Ten fresh PostgreSQL 18.7 clusters yielded 80 successful native restores. Each set of eight ran concurrently with private namespaces and physical filesystem copies. The SQL graph survived and socket identifiers changed. Its median of 5.64 s at 20,000 products was lower. The guest tests used PostgreSQL 17.12, a full VM per action and a different clock boundary. [Native implementation](checkout/native/fanout.py) · [Records](checkout/evidence/native) · [Failed setups](checkout/evidence/excluded).

## Verify offline

From a clean checkout with Node 24.24+ and Python 3.10–3.14 on macOS or Linux, run the following command. No Boxd credentials, package installation or server are required.

```sh
bash scripts/judge-v93.sh
```

The command checks the file inventory, replays the SQL transcripts and controller history, recomputes the table and baselines, and tests the selector against altered evidence. See [the reproduction guide](checkout/LAB.md) for live tests and [the review checklist](checkout/REVIEW.md) for limits.

**Scope** · One synthetic reservation per run. The authoritative external effect is one etcd record. The HTTP buyer runs outside the guest on the same host. The broker and journal must survive. This experiment covers neither host failure nor TCP migration, arbitrary cross-database writes or real payments. Operator records are locally verifiable and carry no independent Boxd attestation.

To rebuild the [self-contained replay](jury/checkout/build.py), run `python3 -B jury/checkout/build.py /tmp/xorath93.html`. The video uses synthetic English narration, original audio and captures of the replay. [English captions](jury/checkout/en.vtt) · [Figtree license](jury/checkout/OFL.txt).

Original XØRATH code is under [MIT](LICENSE). Third-party dependencies and assets retain their licenses, including [Public Sans](postgres/viewer/OFL.txt).
