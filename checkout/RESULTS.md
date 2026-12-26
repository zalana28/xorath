# Last unit · verified decisions

Each cell shows the price returned to the original buyer, in cents. A, B and C name the feeds and coupon that were **kept**. The selector sees the eight results in shuffled order. The column names below come from the deal revealed after execution.

| Case | None | A | B | AB | C | AC | BC | ABC | Keep | HTTP | Controller kills |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- | ---: |
| [qprod1](evidence/qprod1/choice.json) | 7631 | 7619 | 7619 | 7607 | 7623 | 7611 | 7611 | 7601 | — | [impossible · 422 / 422](evidence/qprod1/external.json) | [3](evidence/qprod1/events.jsonl) |
| [qprod2](evidence/qprod2/choice.json) | 7631 | 7619 | **7606** | 7601 | 7623 | 7611 | 7601 | 7601 | B | [sold · 201 / 200](evidence/qprod2/external.json) | [5](evidence/qprod2/events.jsonl) |
| [qprod3](evidence/qprod3/choice.json) | 7631 | **7606** | 7619 | 7601 | 7623 | 7601 | 7611 | 7601 | A | [drift · 422 / 422](evidence/qprod3/external.json) | [0](evidence/qprod3/events.jsonl) |
| [qprod4](evidence/qprod4/choice.json) | 7631 | **7606** | **7606** | 7601 | 7623 | 7601 | 7601 | 7601 | — | [ambiguous · 422 / 422](evidence/qprod4/external.json) | [0](evidence/qprod4/events.jsonl) |
| [qprod5](evidence/qprod5/choice.json) | 7631 | 7614 | 7619 | 7602 | 7623 | **7606** | 7611 | 7601 | AC | [sold · 201 / 200](evidence/qprod5/external.json) | [0](evidence/qprod5/events.jsonl) |
| [qprod6](evidence/qprod6/choice.json) | 7631 | 7618 | 7619 | **7606** | 7623 | 7610 | 7611 | 7601 | AB | [sold · 201 / 200](evidence/qprod6/external.json) | [0](evidence/qprod6/events.jsonl) |
| [qprod7](evidence/qprod7/choice.json) | 7631 | 7619 | 7626 | 7614 | 7623 | 7611 | 7618 | **7606** | ABC | [sold · 201 / 200](evidence/qprod7/external.json) | [0](evidence/qprod7/events.jsonl) |
| [qprod8](evidence/qprod8/choice.json) | 7631 | 7619 | 7614 | 7602 | 7623 | 7611 | **7606** | 7601 | BC | [sold · 201 / 200](evidence/qprod8/external.json) | [0](evidence/qprod8/events.jsonl) |
| [qcpu1](evidence/qcpu1/choice.json) | 7631 | 7620 | 7620 | 7609 | 7623 | 7612 | 7612 | 7601 | — | [impossible · 422 / 422](evidence/qcpu1/external.json) | [0](evidence/qcpu1/events.jsonl) |
| [qcpu2](evidence/qcpu2/choice.json) | 7631 | **7606** | **7606** | 7601 | 7623 | 7601 | 7601 | 7601 | — | [ambiguous · 422 / 422](evidence/qcpu2/external.json) | [0](evidence/qcpu2/events.jsonl) |
| [qcpu3](evidence/qcpu3/choice.json) | 7631 | 7617 | 7620 | **7606** | 7623 | 7609 | 7612 | 7601 | AB | [sold · 201 / 200](evidence/qcpu3/external.json) | [0](evidence/qcpu3/events.jsonl) |

The first eight rows use a controlled 28-second worker. The last three use an in-flight full-text query on a second host and a separate deal. Each row has its own Point. A matching price only counts if the other checks pass. A changed amount and a competing buyer both received HTTP 409 in every row.

## Case 2 · the controller loses the reply

The customer request started before capture. Times are milliseconds after the external client started its first request. The journal advances on takeovers too. A dash means the log entry carried no revision.

| ms | Event | Phase | Revision |
| ---: | --- | --- | ---: |
| 54 | request | requested | 20 |
| 77 | owner | requested | 21 |
| 82 | takeover | requested | 22 |
| 13782 | captured | captured | 23 |
| 13788 | SIGKILL | captured | 23 |
| 13795 | takeover | captured | 24 |
| 22032 | partial | partial | 25 |
| 22043 | SIGKILL | partial | 25 |
| 22058 | takeover | partial | 26 |
| 75629 | recovered-arm | — | — |
| 75636 | collected | collected | 27 |
| 75645 | decision | — | — |
| 75650 | chosen | chosen | 28 |
| 75656 | SIGKILL | chosen | 28 |
| 75664 | takeover | chosen | 29 |
| 75928 | winner-lost | — | — |
| 104542 | winner-replayed | — | — |
| 104963 | checked | checked | 30 |
| 104972 | SIGKILL | checked | 30 |
| 104978 | takeover | checked | 31 |
| 105032 | committed | done | 32 |
| 105035 | duplicate-blocked | — | — |
| 105184 | admitted-lost | — | — |
| 105184 | switch-refused | — | — |
| 105187 | SIGKILL | done | 32 |
| 105194 | takeover | done | 33 |

The [full event log](evidence/qprod2/events.jsonl) includes all seven rejected commands from the previous owner. Compare the [recovered arm](evidence/qprod2/retry.txt) with the [replacement checkout](evidence/qprod2/replacement.txt), then compare the [recorded writer](evidence/qprod2/final.json) with the [HTTP response](evidence/qprod2/external.json).

Rebuild with `python3 -B checkout/results.py --write`. The offline judge runs the same reconstruction and rejects any difference.
