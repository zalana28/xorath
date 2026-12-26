# Matched migration trials

Each of five private 8-vCPU Boxd hosts ran four successive trials. Each trial prepared a new 20,000- or 300,000-product catalog and captured a new Point. The source VM stopped. Every method in the trial used its own eight isolated guests, the same eight responses and the same input disk. The source catalog and binary export were already present. Resume time includes Point capture and stopping the source. All methods include guest creation, the intervention, checking the original clients' replies or the replacement clients' replies and retrying the order. Guests were cleaned up between methods, outside the clock.

The [schedule](plan.txt) was drawn before the timing campaign. Within each size, include all six method orders once, sample four of the six again without replacement, then shuffle. Each method appears in each position. Rows across a host can share caches. These are ten repetitions on five hosts per size. Hardware placement and noise from other tenants are uncontrolled.

[Batch measurements](batches.csv) contain one observation per eight guests. Report the median and full observed range. For speed ratios, divide the two elapsed times **within each trial**, then take the median of the ten ratios. Averages of branch times would double count parallel work.

CPU is the busy share of the first eight fields of the inner Linux controller's aggregate /proc/stat, excluding idle and iowait. Guest time is already included in user time. Peak memory is the maximum sampled MemTotal minus MemAvailable, in GiB, at roughly 250 ms intervals. Both include controller services. Sampled resource windows exclude initial Point capture, source stop and teardown. They are neither per-process accounting nor the Boxd bill.

## Reproduce

- From the repo root, run `python3 -B checkout/bench/report.py` for the saved experiment. The archive contains all plans, before and after records, trial clocks, transcripts, cold-boot reports and cleanup inventories.
- For a paid run prepare a dedicated lab as in [the lab guide](../LAB.md). Run `bash checkout/bench/start.sh b1` with its private XR_TMP exported. Repeat b2 through b5 on their own new hosts. The script builds a copy of the v9.2 driver with only the explicit order, resource sampler and corresponding source hashes added. It transfers each set of records after every trial. Validate the host's full directory with `python3 -B checkout/bench/audit.py "$(cat "$XR_TMP/last")/runs" b1`. Use the matching label on the other hosts.
- To audit a new schedule generate a new plan in a separate checkout before provisioning. Combine the run directories in an empty directory and use `python3 -B checkout/bench/package.py DIRECTORY` in that checkout to regenerate the archive, then `python3 -B checkout/bench/report.py --write`. The package command writes a new evidence file. Keep archived results intact.
