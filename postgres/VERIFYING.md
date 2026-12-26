# Evidence map

All paths below are relative to the extracted package. Open **index.html** offline. Select the price test for the four incidents with different decisions. The selector has its own Node.js test. The independent audit uses Python and parses the raw PostgreSQL output.

| Question | Where to inspect |
| --- | --- |
| Which inputs and binaries ran? | Each run's plan.json lists its fixture and SHA-256 file hashes. src/matrix defines the main incidents. |
| Did a guest resume the real waiting sessions? | Compare source.json with vm0-before.json in evidence/qa1. The lock modes, transaction times, waiting PIDs, clients and local socket identifiers match. The same check applies to every guest. |
| Did the order and all rankings survive? | decision.json, retained.json, oracle.json and the matching vmN.txt. The oracle recomputes each ranking with SQL after the decision. |
| Could a new connection see the pending ranking? | source.json has the worker receipt, imported snapshot count and separate reader. cold-boot.json contains recovery events and the missing snapshot response. |
| Did the original queue change? | evidence/qa4/guard.json records a successful application to the source. The file evidence/qa5/guard.json records a refusal. The check and execution are separate operations. |
| What was the relative cost? | evidence/qb1/trials.json and evidence/qb2/trials.json. The eight branches in each method share a single elapsed time. Never sum the repeated batch times in results.csv. |
| What if the two locks look identical? | evidence/qp1 through qp4 contain eight armN.txt transcripts each. Compare the approved amount in plan.json, adjustments in the branch transcript and pick in decision.json. |
| Is the original state intact? | Every price decision records a second reading of the five source sessions. The audit requires equality with the initial recording after all branches have finished. |
| Is another checkpoint method possible? | evidence/control.json and evidence/ipc.json are separate Ubuntu process-tree controls. The successful restore reused one filesystem. |
| Which failures are excluded? | pilots/README.md lists the exploratory runs, incomplete first scale record and setup failures. |
| Which VM resources were left? | Each verified case has closed.json covering only its own label. inventory.txt in evidence covers the final second host. |

The replay has 80 selectable branch outcomes. The 48 comparative benchmark branches appear in the timing view as six batches. The results.csv file lists all 128 main, price and comparative branches. The six extra single-action Point restores and twelve single-action SQL and binary comparisons have their own JSON records. They do not contribute to this branch count.

When serving this locally, open index.html directly. The viewer has no external script imports or telemetry. It does not require Boxd access or a running database.
