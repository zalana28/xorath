# Boxd lab report · 22 December 2026

Frankfurt · 8 vCPU / 32 GiB Boxd worker · Ubuntu under nested KVM · Linux 7.0.0-48-generic · Virtax 0.1.16 · Node 24.24.0

| Strategy | Exact scenarios | Incorrect records | Mean CPU ms | Mean guest ms | Mean RSS MiB |
|---|---:|---:|---:|---:|---:|
| Perceptron | 20/20 | 0 | 779.58 | 922.91 | 57.7 |
| Decision stump | 20/20 | 0 | 829.56 | 971.07 | 57.8 |
| Gaussian naive Bayes | 20/20 | 0 | 1,238.95 | 1,349.59 | 58.6 |
| Nearest neighbor | 20/20 | 0 | 1,338.47 | 1,448.31 | 58.4 |
| Incumbent | 0/20 | 4,480 | 852.67 | 983.33 | 57.8 |

## Interpretation

The main run used Point `pnt_95fb2ca8aaad811ab87b`. All 100 competition VMs returned results. The faulty policy rejected the final unit at order 777. Stock or acceptance stayed different for the remaining 224 records in each scenario. Four learned policies matched the oracle. A separate 101st restore reproduced the winner on scenario zero. Its generated rule accepts a nonnegative stock margin. Seven preliminary probe restores from another Point were excluded from these figures.

The signed run took 210.157 seconds from starting the controller experiment through cleanup, before signing. The 100 traces represent 100,000 recorded rows. Only 500 records per competitive branch were executed after restore. The shared prefix ran once in the source. The scenario index changes order 801 replenishment and later demand. Faults also vary by scenario.

Guest times include the fault probe and workload. CPU is process CPU, excluding separate child CPU. RSS is sampled after the workload. Estimated branch microdollars use elapsed restore-to-result time multiplied by a reference rate of USD 0.061 per hour for 1 vCPU plus 1 GiB. This excludes setup, cleanup and disk, and is separate from the actual Boxd host invoice. One run cannot establish a consistent performance advantage. These results do not measure the overhead relative to a cold boot.

## Checks

- [Controller log](evidence/controller.log) records the 100 unique machine completions and recovery. Cleanup inspected only the run label.
- [Boxd tests](evidence/boxd-checks.txt) cover all traces, tampering, wrong issuer, policy substitution, lifecycle checks, stock changes and browser interactions. Chromium rendered 320, 390, 1024 and 1440 pixel viewports. The live feed test on the outer host copied successive in-progress snapshots from the inner controller and observed the count advance from 31 to 35.
- [Final inventory](evidence/inventory.txt) shows zero machines, Points, disks and networks. The dedicated Boxd host was subsequently deleted.
- The text logs are unsigned supporting materials. The Ed25519 signature covers only the payload of proof.json.
