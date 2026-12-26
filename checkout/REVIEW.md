# What to challenge in v9.3

Run `bash scripts/judge-v93.sh` at the repository root. The offline checks read the actual recordings. Only the arithmetic analysis and regression tests generate hypothetical inputs.

| Review | Reproduce the finding | Boundary |
| --- | --- | --- |
| X14 · Can one branch predict the rest? | [Old predictor](prior.py) recovers 4/4 choices. [New baseline](baseline.py) peaks at 5/8 for one fixed action. | Even two fixed prices separate the eight recorded examples in hindsight. This measures selection before publication. |
| X15 · What if a candidate or controller dies? | [Case 2](evidence/qprod2/events.jsonl) interrupts one arm, loses the chosen VM, stops the admitted VM and kills five controller processes. [Case 1](evidence/qprod1/events.jsonl) exercises three more restarts on an abstention. | The broker stays alive and holds the VM handles. The new process takes over a decision, not the whole host. |
| X16 · Is checking the price enough? | [Revision 41 loses to 43](evidence/qprod3/events.jsonl). [Publication](src/run.mjs) changes writer, stock and order together in one [etcd transaction](../resurrection/journal.mjs). | A single authority and one reservation. No dual write to the stopped PostgreSQL source. The previous migration exercise remains unchanged. |
| X17 · Is the winner scripted? | [Deal](evidence/deck.json) and [plan](evidence/qprod2/plan.json) match by digest. [Replay](verify-selector.mjs) rotates results, varies the quote and corrupts receipts. | The generator creates designed cases. The trusted broker knows the deal. The selector sees an unlabeled array of results, including incidental metadata. |
| X18 · Does the speedup repeat? | [Twenty matched trials](bench/batches.csv), all six method orders at each size, [controller CPU and memory](bench/README.md). | Five hosts, two trials per size on each host. Cache and placement effects may remain. These timings cover the migration rehearsal only. |
| X19 · Does anything happen without a release command? | [Live query](src/workload.sql), [original SQL sessions](evidence/qcpu3/source.json) and [outside HTTP client](evidence/qcpu3/external.json). [Deadlock](evidence/qprod2/deadlock.json) on a separate table. | The three CPU runs complement the controlled worker. The external client talks to the broker on loopback, outside the guest. SQL clients stay inside. |
| X20 · Could native checkpointing do it? | [CRIU](native/series.py) restored eight process trees concurrently in each of ten 20k trials. All 80 passed the SQL checks. | PostgreSQL 18.7, private namespaces, privileged host operations. One successful pilot plus two failed setups are excluded from timing. |
| X21 · Which parts are new? | [Release history](../README.md#what-we-built-during-the-hackathon), [v9.2](../V9.2.md), [v9.1](../V9.1.md), [lab instructions](LAB.md). | The v9.3 film and interactive replay follow case 2. The v9.2 release has its own [archive](https://zalana28.github.io/xorath/postgres/). |

## How to read the comparison

The baseline groups cases by prices for one fixed subset, then awards the most frequent correct decision in each group. A tie means any most frequent response earns the same number of correct cases. The two reasons for abstention count as a single decision. The price-returning actions, coupon flag and other normalized business fields have no further variation within a price bucket for a fixed mask. Timing, VM IDs, backend identifiers and access to the deal are excluded. The result is deliberately optimistic and uses the answers in hindsight.

The eight ceilings, in order from keeping nothing through keeping everything, are **2, 4, 4, 5, 2, 4, 4, 3**. For instance, keeping everything in cases 2 and 3 returns $76.01 both times. To get $76.06 case 2 requires keeping B alone, while case 3 requires A alone. Only afterwards does the publication test introduce a new price revision in case 3.

The separate model enumerates 29³ equally weighted triples, with each hidden offer between 1¢ and 29¢. The best one, two and three fixed observations give 20,640, 21,929 and 24,389 correct decisions respectively. Keeping A alone, B alone and C alone reveals every individual discount. This arithmetic comparison does not execute PostgreSQL or estimate how frequently real offers occur.

## Evidence boundaries

The [decision table](RESULTS.md) counts 64 primary and 24 CPU results. Replacements, [development exclusions](LAB.md#development-exclusions), a [fresh single-round reproduction](evidence/smoke/qprod1) and the native pilot are outside those totals. The reproduction used the documented launcher on a seventh new Boxd machine. It returned two candidates and declined the order. The original eight rounds ran with the same guest and controller code, collecting each round individually.

[Lab summary](evidence/labs.json) contains redacted usage readings and deletion checks for just the newly created hosts. A false `complete` field means the cost reading is provisional. The local [manifest](SHA256SUMS) detects changes after packaging. Neither the manifest nor the deck digest independently authenticates the Boxd account, timestamps or operator.
