# Which price feed would you cancel?

Open the [price lab](https://zalana28.github.io/xorath/#prices). The two feeds show the same lock request and the customer expects $76.06.

1. In Case 1, compare the two **Cancel B** VMs. Both give the correct price. Rolling back the worker loses all 20,000 rankings.
2. Keep **Cancel B** and **Commit** selected. Switch to Case 2. The same intervention now misses the quote. Find the safe VM and inspect its receipt.
3. In Case 3 the two adjustments add up to the promise. In Case 4 no combination works. Ask for the safe VM and watch XØRATH abstain.
4. Open [Migrations](https://zalana28.github.io/xorath/#migration). The early commit gives the expected order and rankings but also adds two columns. Cancelling both migrations preserves the schema.
5. Compare the eight-way migration rehearsal with cold SQL and binary restores. These timings are separate from the four price incidents.

## Why this belongs on Boxd

A disk copy with all the catalog records is still missing the five active sessions. A binary export makes the ranking calculation cheap to rebuild. Neither one carries the blocked customer request forward. We used a Virtax Point on Boxd to run incompatible interventions against copies of the same server and clients. The guest filesystem, uncommitted work, socket endpoints and lock queues travel together.

## Questions worth asking

**Could a DBA solve the simple migration incident directly?** Yes. Under this policy, cancel both migrations. The price cases test a harder problem. The same visible wait graph can hide different changes. The point of the experiment is to rehearse consequences before touching the live queue.

**Could another checkpoint system work?** Yes. CRIU restored one process tree with a separate IPC namespace on the Ubuntu controller. We did not try to run eight concurrent CRIU restores or compare other VM snapshot systems. The evidence establishes the benefit of full-state branching under this setup.

**What is still missing?** The customer clients are inside each guest, the ranking worker is deliberately parked, and the input data is synthetic. No live payment, external client connection or production failover is involved. The original queue check can race with subsequent changes. A live deployment would need an atomic admission protocol and control of external effects.
