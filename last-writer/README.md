# The Last Writer

Follow [payment #170041](evidence/loss.json) through a real Boxd machine deletion. Compare repairs generated from a faulty guest, see a deliberate refusal, then inspect a method that uses 16 intact rows to recover the pricing rule.

[Results and limitations](REPORT.md) · [Run locally or on Boxd](LAB.md) · [Experiment plan](PLANS.md)

Keep this folder beside the signed [original engine](../immortal/). Use Node.js 24.24+ and Python 3. Run these commands in this directory.

```sh
(cd ../immortal && npm ci --ignore-scripts --omit=optional && npm run verify)
node --test *.test.mjs
node verify.mjs
python3 independent.py
node export.mjs ../last-writer.html
```

The local verification reads recorded evidence. The commands in LAB.md for a fresh lab allocate actual resources. The destructive drill has its own preparation step and requires a second explicit machine ID.
