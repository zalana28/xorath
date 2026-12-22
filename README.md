# XØRATH v5.0 · The Multiverse Engine

**Can a service prove a repair works before accepting it?**

XØRATH captures a failing service with [Virtax](https://github.com/boxd-sh/virtax). One VM reproduces the bug. Two others run the proposed fix from the same checkpoint. The lab controller checks the original service again after a restart before it exports the repaired module.

[Download the release](https://github.com/zalana28/xorath/releases/tag/v5.0.0) · [Read the Boxd results](multiverse/auto/REPORT.md) · [Inspect a generated patch](multiverse/auto/evidence/approved-ship/model/repair.diff) · [Open the original Forkline demo](https://zalana28.github.io/xorath/)

## Follow a repair

The shipping service charged for one kilogram when it should have charged for two. Given a contract and examples, a local Qwen coding model suggested a rounding change. A bounded search moved the rounding step to the weight calculation. The engine tested the result against separate cases withheld from the model.

1. Compare the [shipping contract](multiverse/auto/shipping/contract.json) with the [accepted change](multiverse/auto/evidence/approved-ship/model/repair.diff).
2. Inspect the [rejected attempt](multiverse/auto/evidence/rejected-run.log). The guest check failed, so the controller withheld approval. The original logs leave the cause unresolved.
3. Read the [successful run](multiverse/auto/evidence/inference.log) and [multi-host drill](multiverse/auto/REPORT.md). The drill used the repaired **invoice** module on two Boxd workers.

## Verify the evidence

Use Node.js 24.24 or newer and npm. From the repository root or the extracted release ZIP, run

```sh
cd multiverse/auto
npm ci --omit=optional --ignore-scripts
node verify.mjs
npm test
```

These checks need no model weights, API keys or running VMs. The verifier checks the operator signature, reconstructs the repairs and compares the three ledger histories. The [live guide](multiverse/auto/README.md) covers local inference and Virtax setup. The lab operator signed the evidence. Independent attestation is outside the scope of this release.

## Explore the experiments

| Question | Boxd observation | Reproduce |
| --- | --- | --- |
| Can the model and search repair a function without developer patches? | Discount and shipping repairs passed 126,106 additional arithmetic comparisons. Four successful runs used 12 restores. | [Autonomous repair](multiverse/auto/) |
| What happens when a worker stops? | All nine requests made with one worker down succeeded. With both workers unavailable the gateway returned 503. After recovery all three ledgers agreed on 12 unique IDs. | [Recovery drill](multiverse/auto/REPORT.md#host-recovery) |
| Can an HTTP 200 hide broken data? | A content check caught corrupted text. A partial release failed the canary. | [Service recovery](multiverse/heal/REPORT.md) |
| Which policy handles the final unit of stock? | One Point produced 100 branches across 20 scenarios. Four policies passed all 20. The incumbent failed all 20. | [Multiverse](multiverse/) |
| Where did a pipeline first diverge? | The v4 debugger compares output, state and files against a replay control. | [Counterfactual Debugger](debugger/) |

**Try the inventory replay offline.** Download [Observatory.html](https://github.com/zalana28/xorath/releases/download/v5.0.0/XORATH-v5.0-Observatory.html), open it locally, choose B001 and inspect order 777. Change the quantity to two, then choose **Show repair**. The replay uses recorded traces from the inventory experiment.

## Scope

The repair engine accepts a restricted JavaScript function with numeric inputs and a single return expression. Developers supply the expected behavior and tests. The replica experiment keeps a single durable coordinator. It tests worker outages and retry handling. Coordinator failover and arbitrary production code changes remain outside the experiment.

The [v3.1 Championship Edition](https://github.com/zalana28/xorath/tree/v3.1.0) and its [65-second walkthrough](https://zalana28.github.io/xorath/video/) remain available separately.
