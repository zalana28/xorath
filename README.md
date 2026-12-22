# XØRATH 7.0 · IMMORTAL

**Payment #170041 was waiting in a queue when we destroyed the entire Boxd machine running the primary writer.** The replica was 17 transactions behind. Could it safely take over?

[Inspect the handoff](last-writer/evidence/loss.json) · [Read the experiment report](last-writer/REPORT.md) · [Reproduce on Virtax](last-writer/LAB.md) · [Follow the original investigation](V5.md)

## The Last Writer

Two independent Virtax clusters restored the same verified repair from separate Points. With the primary gone, a separate witness confirmed removal through Boxd, signed a promotion and reconciled its durable journal with the surviving VM. The standby served #170041 over HTTP. All **99 payments** matched the expected ledger and replay inserted **zero duplicates**.

The interval from confirmed machine deletion to verified writer activation was **4.798 seconds** in this single Frankfurt experiment. The witness survived. This measures a controlled failover, with no claim of physical host separation or a service-level guarantee.

## Try it without a cloud account

From the repository root with Node.js 24.24 or newer, run the following commands. Use an unused filename for the replay.

```sh
cd immortal
npm ci --omit=optional --ignore-scripts
npm run verify
cd ../last-writer
node --test *.test.mjs
node verify.mjs
python3 independent.py
node export.mjs ../last-writer.html
```

Open **last-writer.html**, choose **Play handoff** and follow #170041. Select **Half-dollar blocks** and compare **Boundary prompt** with **Boundary + compiler**. The first passed 128 new payments and still failed to repair the old ledger. Choose **Inspect the refusal** to see what happened when all seven strategies failed.

## What we built during the hackathon

This edition adds an external payment journal, host-loss experiment, blind VM trials, a repair learned from intact invoices, independent verification and a replay. The original IMMORTAL cohort below uses a different workload. Its signed files remain intact in [immortal/](immortal/).

## Original IMMORTAL experiments

**Can the repair survive the death of the process promoting it?**

A payments service is returning HTTP 200 and issuing incorrect invoices. XØRATH captures its running state with [Virtax](https://github.com/boxd-sh/virtax), races seven remedies in isolated VMs, and reproduces the winning repair on an eighth restore. Then it kills the promotion controller after the route has moved.

[Watch the live lab recording](immortal/immortal.mp4) · [Read the measurements](immortal/REPORT.md) · [Inspect the first recovery](immortal/evidence/a/1.json) · [Run the live console](immortal/LAB.md)

**Boxd results** · 30 verified recoveries · 240 restores · 10 controller restarts · 16,981 fresh payments reconciled. Median recovery took 53.26 seconds. The p95 gateway acknowledgement was 12.41 ms.

## Try the four-crash experiment

Open the replay and choose **Explore four controller crashes**. Step through five successive processes. The first dies before any checkpoint exists. The fourth dies immediately after activation. The fifth reads the actual Virtax route and writer states and verifies the result without activating twice.

[Read the two supplemental runs](immortal/REPORT.md#supplemental-experiment--four-deaths-in-one-handoff) · [Inspect the model input from the live guest](immortal/evidence/stress/outside/observed.json) · [Examine all five process decisions](immortal/evidence/stress/outside/incident.json)

The 30-run benchmark uses a fixed proposal pool. The separate stress experiment generates fresh proposals from the faulty VM. It also exercises a gateway running outside the nested cluster with a single address for submission and status reads.

## Start with incident 01

1. Select **Code only**. All 64 future payments pass. The old invoices are still wrong.
2. Compare **Qwen A** with **Qwen B**. Two plausible source patches behave differently under SQLite division. Open the generated SQL to see exactly which rows each proposal could touch.
3. Inspect invoice **169002** in the forensic view. The original VM charged 344,955 cents. The independent invoice reference requires 344,956. Enter **169001** to see a protected fixed-rate invoice.
4. Open the route evidence. The promoted VM refused writes until checked, a stale replica was refused before fencing, and a separate injected failure forced rollback.

## Rebuild the earlier four-crash replay

Run with Node.js 24.24+ from the repository root. Open the generated HTML locally.

```sh
cd immortal
npm ci --omit=optional --ignore-scripts
npm test
npm run verify
node export.mjs ../immortal-review.html
```

The [implementation guide](immortal/README.md) separates queue acceptance from settlement, documents the operator signature and explains the four-host experiment. This is a synthetic, single-writer recovery lab. The model generates bounded JavaScript and SQL expressions. Each cluster runs independently.

## Earlier experiments

| Edition | Question |
| --- | --- |
| [6.0 · PHOENIX](phoenix/) | Can a VM repair both application code and an existing SQLite ledger? |
| [5.0 · The Multiverse Engine](V5.md) | How do 100 branches compare, and can an application recover across workers? |
| [4.0 · The Counterfactual Debugger](debugger/) | Where did a pipeline first diverge? |
| [3.1 · Championship Edition](https://github.com/zalana28/xorath/tree/v3.1.0) | Can a blind investigator find one edit among a million transactions? |

The original [Forkline replay](demo/index.html), [video](demo/video/forkline.mp4) and root toolchain remain available. The new lab is self-contained under [immortal/](immortal/).
