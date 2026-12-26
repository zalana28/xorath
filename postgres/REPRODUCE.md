# Reproduce the queue

## Check the saved incident without cloud access

Use Python 3.10+ with assertions enabled in the extracted directory. The Python checks use the standard library. Node.js 24.24+ runs the independent permutations against the selector used by the lab.

```sh
python3 -B verify.py evidence
python3 -B check_table.py
node check-rule.mjs evidence
python3 -B -m unittest -v test_verify
python3 -B viewer/build.py evidence /tmp/queue-review.html
```

The HTML works offline. Each plan records executable file hashes. The verifier pairs the raw client transcripts with JSON records and independently checks the expected rules. Negative tests edit temporary copies. The checksum list detects changes against this export. It is an operator record without independent attestation.

## Fresh paid lab

Use an empty, private Boxd machine with nested KVM. A live campaign spends credits. Use only disposable synthetic data. Run no part of this test on a shared database. The guest talks to PostgreSQL over Unix sockets. The CLI uses the dedicated lab's SSH helper. The original setup used 8 vCPUs and the XØRATH v9.1 provisioner.

1. Check out [XØRATH at 8fccbbd](https://github.com/zalana28/xorath/tree/8fccbbdd0c5ebb6cb2ca547c790ee63bc8a29d67). Follow [the live lab procedure](https://github.com/zalana28/xorath/blob/8fccbbdd0c5ebb6cb2ca547c790ee63bc8a29d67/resurrection/LAB.md#live-lab) through `bash resurrection/lab/provision.sh`. Use a deletion timer appropriate for your budget. Skip the payment-specific send step and drills. Keep XR_TMP exported as an absolute path in the same shell. The provisioner checks for an empty path and a new private lab.
2. In this package run the following with Bash and your own Boxd CLI credentials. Check the host, privacy and time remaining before starting. One operator, one job at a time.

```bash
cd runner
set -eu
source ./env
boxd machine get "$XR_ID" --region fra --json
./send
./inner 'cd pg;node admin.mjs warm'
./run qa1 20000 41 all
./collect
```

Each job uses a fresh name. Its finalizer removes its own tagged resources. The outer lab stays active until explicit cleanup or automatic expiry. The collect step downloads the full run directory, checks the archive digest and saves its location in `$XR_TMP/last`. Collect even on failure. The originals came from two successive lab hosts. To repeat the remaining runs on one private host if time permits, use

```bash
while read -u 3 -r name rows seed mode; do
  if [ "$name" = qa1 ]; then continue; fi
  ./run "$name" "$rows" "$seed" "$mode" || { ./collect; exit 1; }
  ./collect
done 3<../src/matrix
./run qb1 20000 51 all
./collect
./run qb2 300000 52 all
./collect
```

Run `python3 -B -c 'from verify import audit, Path; print(audit(Path("PATH_TO_NEW_RUNS/qa1")))' ` from the package root to audit an individual new trial. Use `pair` in place of `audit` for qb1 and qb2. The original checksum list covers only the shipped files.

## Separate native controls

The native tests start their own PostgreSQL 18.7 process tree on the Ubuntu lab node. A successful CRIU dump halts this tree before one restore on the same files. The IPC variant uses its own IPC namespace. The controls install CRIU and two client libraries, then extract the server packages locally. Versions in the package repository can change. Run these commands only on a disposable lab, from the runner directory.

```bash
for f in setup.sh control.py ipc-control.py; do
  boxd machine cp --region fra "../native/$f" "$XR_ID:/tmp/xorath/$f"
done
./remote "./inner 'cd lab/pg;bash -s' <setup.sh"
./remote "./inner 'cd lab/pg;cat >control.py;python3 -B control.py' <control.py"
./remote "./inner 'cd lab/pg;cat >control.py;python3 -B control.py' <ipc-control.py"
./collect
```

## Four price incidents

Run these on the same private host before clearing the cache, with the same package uploaded by `./send`. The four jobs and their original VM are test-only. Each source has synthetic price adjustments in two uncommitted sessions.

```bash
for id in qp1 qp2 qp3 qp4; do
  ./inner "cd pg/price;node price.mjs $id" || { ./collect; exit 1; }
  ./collect
done
```

The guest loads the two feed adjustments from a temporary input, stages them in two private transactions and truncates that temporary input before the Point. The controller retains the full fixture for offline verification. The decision module receives the promised charge, session snapshot and observed results. It gets no fixture, candidate labels or per-feed breakdown. It abstains when the number of admissible branches differs from one.

The operator used the same queue script and dependency lock file for the six main incidents. The three-method experiment used its own driver to run all eight responses for each method and allowed up to 120 seconds per inspection. The supplementary price scenario uses a dedicated guest script and the same Virtax lab adapter. Set no endpoint in the guest. PostgreSQL listens only on a local Unix socket.

## Close the lab

Clear only the cache created by this lab after all jobs have exited. For an interrupted job, inspect its own labels, collect partial evidence and use `node admin.mjs clean RUN_NAME` only for that job.

```bash
./inner 'cd pg;node admin.mjs clear'
./inner 'for k in machine disk network point port;do ./vx "$k" list;done'
./collect
```

Confirm the inventories are empty and the downloaded evidence is readable. Follow the original LAB.md teardown for that exact disposable machine before the timer expires. Keep keys, the operator directory, disks and process images private.
