# Reproduce the last-unit rehearsal

## No account needed

From the repository root, run `bash scripts/judge-v93.sh` with Node 24.24+ and Python 3.10+. The command uses the standard library, never connects to a guest and never needs a Boxd token. The records include failed development attempts. Only the eight qprod directories enter the main checkout comparison.

## Paid, isolated execution

Use an empty private Boxd machine with nested KVM. Use synthetic fixtures only. The privileged CRIU setup belongs on a disposable lab. Each lane needs a fresh environment and one operator. The scripts do not operate on a production database.

1. Use [the existing provisioner](../resurrection/LAB.md#live-lab) through `bash resurrection/lab/provision.sh`. Keep XR_TMP, XR_ID and the resulting machine.json and lab.json in the same shell. Stop there, before sending the payment drills. Check the machine, expiry and budget. The trial used 8 vCPUs, 32 GiB and a timed deletion in Frankfurt.
2. From the repo root run **`bash checkout/live.sh 8`**. Use `bash checkout/live.sh` on a new lab for a single round. A single round can legitimately have zero or two passing VMs. Allow time for provisioning, rehearsal and transfer. Each run writes raw receipts, copies them out and checks the archive digest before starting the next. An unexpected execution error fails the campaign and retains partial evidence. Do not clear the operator directory. Inspect the final copy under the path in `$XR_TMP/copied`.
3. To run the additional CPU-bound case on a separate provisioned machine, first run `(cd postgres/runner && ./send)`, then `bash checkout/exercise.sh`. To run just the native control, use the same send step on a fresh lab and run `bash checkout/native/run.sh`. For additional native trials, use `(cd postgres/runner && ./inner 'cd pg;python3 -B fanout.py' && ./collect)`. The checkpoint and all eight physical filesystem copies occupy ephemeral storage. The first laboratory checkout also uses the original v9.2 image cache. The [timing campaign](bench/README.md) runs separately.
4. Use `(cd postgres/runner && ./inner 'cd pg;node admin.mjs clear;cd ..;for k in machine disk network point port;do ./vx "$k" list;done')` after the last run. Check all five inventories, including public ports, and verify local copies. Follow the [lab shutdown procedure](../postgres/REPRODUCE.md#close-the-lab) for only the disposable outer machine. Its timer remains the last safeguard. The [outer shutdown commands](../resurrection/LAB.md#finish-before-the-ttl) check the exact lab before removal.

## What can fail

- The controller starts without an SDK handle. The parent broker binds its IPC channel to a journal epoch. An old child sends six stale commands plus a claimed newer epoch. The broker refuses all seven. The journal is the v9.1 etcd implementation.
- In drill mode the broker kills the decision process after persisting phases, before replying to its command. A stopped arm is restored from the same Point. A stopped winner before admission must reproduce the contract on a fresh VM. After admission the external order remains final even if the selected VM is gone. A surviving broker is required. The experiment does not restart the host, the v9.3 broker or etcd.
- The only externally authoritative record is the etcd reservation and order for that run. A single revision comparison commits the order, unit decrement and writer identity. Two price changes in a row test for an ABA race. This design leaves the original PostgreSQL source stopped. It does not make arbitrary SQL plus HTTP actions atomic, patch the previous migration demonstration, or move TCP connections.
- The HTTP buyer runs on the controller outside the guest and starts before capture. Separate SQL clients inside the guest compete for a single item. The guest controller uses only Unix sockets for PostgreSQL. The HTTP endpoint binds only to loopback. A changed amount returns a conflict. The same request is idempotent. This priority is scoped to one reservation and one item.
- The controlled cases use a 28-second PostgreSQL sleep to hold a reproducible window. There is no release command. Each of three separate qcpu cases performs an in-flight full-text aggregation instead. A guest that misses the snapshot window fails the check. The injected deadlock uses a separate two-row table in the winning guest. It verifies rollback and retry in isolation.
- The three discounts are private to open transactions. The same final amount may arise from different combinations because of the 30-cent cap. The broker knows the test deck. The selector receives the restored cut, the quote and the outcomes. This boundary prevents unintentional use of fixture labels. It is not a sandbox against malicious code reading process files.

## Development exclusions

The first CRIU copy tried to copy a Unix socket. The second restored eight trees, then they lost access to shared PostgreSQL memory. The final control uses private IPC, PID and mount namespaces, physical copies, and System V dynamic shared memory. The first controller attempt stopped after the broker passed a quote object to the numeric selector. Its raw failure and original driver are saved under [excluded](evidence/excluded). The successful retry used the same deck. These excluded records do not enter any median or accuracy total.

The first CPU-bound case reached the aggregation before PostgreSQL assigned an XID. Its SQL records are in [no-xid](evidence/excluded/no-xid). The strict verifier rejected the missing writer identity. The new run explicitly obtains a transaction ID before the computation, preserving the original test deck.
