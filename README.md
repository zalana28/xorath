# XØRATH v7.0 IMMORTAL — The Last Writer

[![IMMORTAL recovery](https://github.com/zalana28/xorath/actions/workflows/immortal.yml/badge.svg?branch=main)](https://github.com/zalana28/xorath/actions/workflows/immortal.yml)
[![Build and Pages](https://github.com/zalana28/xorath/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/zalana28/xorath/actions/workflows/verify.yml)

**Payment #170041 was in the queue when we deleted the primary Boxd machine.** The standby was 17 payments behind. Neither database had #170041. Could the surviving machine finish the job without charging anyone twice?

**[Play the interactive replay](https://zalana28.github.io/xorath/)** · [Watch the 2:10 demo](https://zalana28.github.io/xorath/watch/) · [Inspect the field report](last-writer/REPORT.md) · [Run the Virtax lab](last-writer/LAB.md)

[![The Last Writer replay at the moment the primary disappears, with the standby behind and payment 170041 still queued](jury/preview.png)](https://zalana28.github.io/xorath/)

## Try three decisions in the replay

1. **Play handoff.** Follow #170041 from the external journal to the surviving VM. Watch when the standby gains permission to write.
2. **Choose Half-dollar blocks.** Compare **Boundary prompt** with **Boundary + compiler**. One patch passes all 128 new payments while leaving old invoices wrong. Open the ledger comparison to see why it loses.
3. **Inspect the refusal.** All seven VMs fail one billing rule. See how 16 intact invoices help a later repair recover the rule.

The replay runs entirely in your browser. The [video](https://zalana28.github.io/xorath/watch/) opens with a live lab recording, then walks through separate experiments using recorded Boxd evidence.

## What we built during the hackathon

XØRATH is a recovery lab for a service that can return HTTP 200 and still issue incorrect invoices. [Virtax](https://github.com/boxd-sh/virtax) lets us freeze a running machine as a **Point** and restore independent VMs with the same memory and disk state. Each repair gets its own copy of the incident.

- **Find the damage.** Compare the live ledger with an invoice manifest. Give a local Qwen model the deployed code, billing rule and three faulty examples. Freeze the proposals before drawing hidden payments.
- **Race the repairs.** Run seven alternatives against the same Point. Check future charges, every historical row and SQLite integrity. Refuse promotion if all candidates fail.
- **Recover the writer.** Stage the verified repair in two separate Virtax clusters. A surviving witness journals payments in SQLite, checks the Boxd inventory after removal and signs a promotion for the standby. The new writer replays missing payments and rejects conflicting payloads.

## What happened on Boxd

| Experiment | Observation | Evidence |
| --- | --- | --- |
| Primary machine deleted | **99/99** synthetic payments reconciled. Replaying the batch inserted **0** rows. The standby became active **4.798 s** after confirmed deletion. | [Handoff record](last-writer/evidence/loss.json) |
| Six blind repair races | Seven-way selection passed **5/6**, tying Boundary + compiler alone. The frozen patch passed **1/6**. The first prediction passed **0/6**. | [Race results](last-writer/REPORT.md) |
| Learning from receipts | After one refusal, the learner passed **6/6** reruns. On three new rates drawn after the code freeze, it passed **3/3** against **2/3** for Boundary + compiler. | [New policies](last-writer/evidence/prospective/policies.json) · [Learner](last-writer/learn.mjs) |

The Last Writer covers **17 Points, 62 distinct VM restores and 7,936 probe evaluations**. Competing VMs share test inputs. The three new rates use the same schema and rule family.

The host-loss result comes from **one controlled deletion** in Frankfurt. Including the removal request, takeover took 5.898 s. The witness, standby and Boxd control plane survived. HTTP 202 confirms durable admission only. Physical host separation and cross-region recovery remain untested. The operator signed the evidence. Boxd provided no independent attestation.

## Verify locally

Use Node.js 24.24+ and Python 3.11+ from the repository root. The checks run against recorded evidence without cloud credentials. Choose an unused output filename.

```sh
(
  set -e
  cd immortal
  npm ci --omit=optional --ignore-scripts
  npm test
  npm run verify
  cd ../last-writer
  node --test *.test.mjs
  node verify.mjs
  python3 independent.py
  node export.mjs ../last-writer.html
)
```

Open `last-writer.html` locally. The [independent Python verifier](last-writer/independent.py) lets you check the results alongside the [Node verifier](last-writer/verify.mjs). The [live lab guide](last-writer/LAB.md) documents the separate infrastructure and permissions needed for a real run.

## Earlier experiments

The [original IMMORTAL benchmark](immortal/REPORT.md) recorded 30 recoveries, 240 restores and 16,981 fresh payments using a fixed proposal pool. Two further runs interrupted four successive controllers during one handoff each. [Replay the crashes](https://zalana28.github.io/xorath/immortal/) or [inspect the five controller decisions](immortal/evidence/stress/outside/incident.json). These runs are separate from the counts above.

| Edition | Question | Explore |
| --- | --- | --- |
| [6.0 · PHOENIX](phoenix/) | Can one repair fix application code and an existing SQLite ledger? | [Replay](https://zalana28.github.io/xorath/phoenix/) |
| [5.0 · The Multiverse Engine](V5.md) | How do 100 VM branches compare? | [Replay](https://zalana28.github.io/xorath/multiverse/) · [Release](https://github.com/zalana28/xorath/releases/tag/v5.0.0) |
| [4.0 · The Counterfactual Debugger](debugger/) | Where did a data pipeline first diverge? | [Source at v4](https://github.com/zalana28/xorath/tree/3878a859781565edf4aaee9a6dc0d530b14aa975/debugger) |
| [3.1 · Championship Edition](https://github.com/zalana28/xorath/releases/tag/v3.1.0) | Can 19 yes-or-no questions locate one edit in a million transactions? | [Replay](https://zalana28.github.io/xorath/forkline/) · [Video](https://zalana28.github.io/xorath/video/) |
