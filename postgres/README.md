# XØRATH · The checkout queue

**A customer was quoted $76.06. Two price feeds are waiting for the same lock. Which one should we cancel?**

[Open the replay](index.html#prices) and switch cases without changing the selected response. Each case replays eight real Virtax guests recorded on Boxd. The PostgreSQL statements and blocking relationships look the same at the intervention point. The pending work differs. Try the fourth case and inspect the original client receipt before revealing the decision.

- [Presentation notes](ASK-THE-JURY.md)
- [Results in Indonesian](HASIL.md)
- [Evidence map](VERIFYING.md)
- [Branch outcomes](results.csv)
- [Verifier and live lab instructions](REPRODUCE.md)
- [PostgreSQL controls](evidence/control.json) and [private IPC run](evidence/ipc.json)
- [Pilot failures and exclusions](pilots/README.md)

This is the PostgreSQL experiment in XØRATH 9.2. It reuses the Virtax SDK version, Boxd provisioner and pinned dependencies from v9.1. The [public replay](https://zalana28.github.io/xorath/) is a copy of the self-contained HTML. The v9.1 recovery controller remains unchanged. Open index.html directly or run the verifier without installing packages.

```sh
python3 -B verify.py evidence
python3 -B check_table.py
python3 -B -m unittest test_verify
node check-rule.mjs evidence
```

## Why take a Point?

The pending statements, ranking transaction, pricing sessions, shopper and checkout client are all inside the guest. Replaying SQL and importing a binary checkpoint both recovered the expected final output in the schema-change tests. They opened new connections. Virtax could restore those waiting sessions into separate guests and let their decisions disagree. Everything happens on synthetic data. Outside clients and production traffic are excluded.

## Benchmark boundary

Eight guests per method, including their startup costs, on a single dedicated Boxd host for the paired runs. One measured batch per size. The Point clock includes capture and source shutdown. Both cold controls get the original input disk at no preparation cost.

| Products | Virtax Point | SQL replay | Binary checkpoint |
| ---: | ---: | ---: | ---: |
| 20,000 | 12.600 s | 42.231 s | 35.183 s |
| 300,000 | 21.191 s | 114.681 s | 57.338 s |

At 300,000 products the ratios were 5.41× against SQL and 2.71× against binary import. These wall times are specific to isolated eight-way rehearsals. They do not measure the speed of PostgreSQL recovery on a pre-warmed standby. CRIU restored one process tree after extra IPC setup. We did not measure eight concurrent CRIU restores.

Code is MIT licensed. The viewer includes Public Sans under its own [OFL](viewer/OFL.txt). The SHA-256 inventory accompanies the operator evidence. No VM disks or private Boxd credentials are included.
