# Experiment design

## Snapshot and restore

| Branch | Continuation from P50 | Required result |
| --- | --- | --- |
| H | Hash table | Reference digest |
| D | Convert the existing table to indexed arrays | Same digest as H |
| J | Same conversion, then edit one amount | Independently calculated edited totals |
| R | Clean replay from the original Point | Same digest as H |

The controller uses the [Virtax SDK](https://github.com/boxd-sh/virtax) for machine creation, guest filesystem transfers, guest-service calls, Point capture, disk copies, lifecycle events and cleanup. It verifies the boot disk, network and machine IDs in recorded lineage. The service must acknowledge capture and restore before work continues. On the test host, branches ran sequentially to fit one worker.

1. **P0** keeps a generated CSV and a waiting process. A fresh P0 fork runs each benchmark trial or creates P50.
2. **P50** keeps the aggregation, byte offset 8,278,365 and marker in process memory. A new guest inherits the state. Only J receives a nonzero edit after restore. A private file written by each fork must be absent on the next.
3. **Search** compares signed 64-bit cumulative amounts from D and J. A single nonzero edit makes the predicate monotone. Two to the power of 19 covers 500,000 possibilities. The controller enforces the midpoint, probe count and final equality. The trusted controller knows the choice. The separate restricted Node process receives no API key, files from the case, or hidden index.
4. **Evidence** includes the events, point origins, measurements, result and a SHA-256 digest over canonical JSON. A digest detects changes relative to a trusted copy. It cannot establish who recorded the run. The source, verifier and repeat executions make the claim testable.

The input is deterministic. For index i, group = (37i + 17) mod 1000 and cents = 1 + ((7919i + 23) mod 100000). The output is sorted group,count,cents with LF endings. An independent TypeScript implementation checks the edited aggregate. Only a single valid edit in the second half is supported.

## Original results on Boxd

Two independent orders on the same worker selected M1 after a per-guest input checksum. It won all ten processing comparisons. The median time reductions were **23.64%** and **28.86%**. The full VM trials went in opposite directions. Neither passed the release threshold. The [engineering record](RESULTS.md) includes the first-read experiments, paired measurements, fault tests and limits.

With the Point ready, two simultaneous M1 jobs finished sooner than two serial jobs in **10 of 10 comparisons**. The median time reductions were 22.95% and 17.83% across the two orders. Individual VM latency increased from 3.54 s to 5.58 s. Use overlap when the time to finish the group matters most.

The [end-to-end report](END-TO-END.md) measures scheduling, cold launches and sharing a Point between two batches. Open **Benchmarks**, select **Original** and expand **Compare group time and single VM latency** for paired measurements. The [operator guide](OPERATIONS.md) explains the three live CLI modes. The paired run compares identical M1 jobs. The original competition between algorithms stays serial.

## Strategy lab

A is sequential, B parses then aggregates on two threads, C batches 1,000 rows and D adapts its batch size. The current second generation compares a 256 KiB streaming reader plus dense storage (M1), the same reader with a hash table (M2), and dense storage with the parent's reader (M3). The original 34-trial archive uses older variant names. Displayed timings refer to the strategies in each file.

The tested C++ program contains reviewed templates. The generator accepts an exact registered parent only. Each strategy gets one warm-up and three measured trials in seeded order. Candidates within 5% of the fastest median are ordered by peak RSS, CPU time and ID. The finalists exclude control A. The trial limit and ten reserved validation runs determine admission. Under 38 executions the pool keeps A and the combined candidate. The experimental priority formula does not control trial scheduling.

Five alternating fresh pairs compare the finalist with A. A positive verdict requires at least four wins and a median improvement of at least 5%. Compare **processing time** after input verification with **full trial time** including VM provisioning, verification, result retrieval and cleanup. The first-read trials show high variability. See [all measured outcomes](RESULTS.md) before interpreting an individual verdict.
