# Operator guide

## Local console

Use the project root as the working directory. On a machine with Node 24+, C++17, npm, Redis 7, OpenSSL and PostgreSQL tools installed, run the README steps. If PostgreSQL is installed in a version-specific directory, add its bin directory to PATH. Node 24+ is required for the restricted investigator process. The test database and queue stay in .runtime. No API key is required for local work or archived runs.

The UI and API share one loopback origin. Keep it private. This is a trusted operator tool with session separation. It lacks public authentication, TLS termination and distributed controller failover. One controller holds a database advisory lock. One worker consumes jobs. A new controller marks unfinished runs failed. Before the first SDK call, the controller records the exact job label and endpoint fingerprint. On restart it checks those records and reconciles interrupted jobs before accepting more traffic. A missing cluster configuration or mismatch blocks recovery. Check the inventory if this happens.

To stop a controller started from a terminal, press Ctrl+C there. Then, if you also want to stop this checkout's stores, run `bash scripts/stop.sh`. Local history persists on disk. The startup script will reuse it. Keep .runtime private. The archive folder contains only reviewed demo evidence.

## Live Virtax setup

Use an isolated Linux x86-64 worker with KVM and matching kernel build support. The archived setup was Virtax 0.1.16, SDK 0.1.16 and build 8d23ae4870007834. The Boxd guest exposed KVM. Ubuntu was started inside it because the outer kernel lacked matching headers. We ran the official one-server installer in that Ubuntu guest. This extra virtualization layer affects latency. A compatible dedicated Linux host is simpler.

Follow the [official one-server guide](https://docs.virtax.dev/setup/one-server) and [guest service reference](https://docs.virtax.dev/setup/services). The application does not provision the physical host. Prepare a new isolated cluster or use one you administer. Never apply an installer config to a shared worker without scheduling its maintenance.

### Build two artifacts

Build the runner for Linux amd64 even if the controller runs on a Mac. A Linux machine with g++ and static runtime libraries can use the same command as the test lab.

```sh
mkdir -p .runtime/linux
g++ -O3 -static -std=c++17 -pthread native/engine.cpp -o .runtime/linux/runner
.runtime/linux/runner selftest
```

On a Docker build host, the equivalent target is `docker buildx build --platform linux/amd64 --target binary --output type=local,dest=.runtime/linux .`. The QA build used `bash scripts/lab-build.sh` with a pinned compiler and disabled build-step networking. Copy the resulting runner to the controller. Set FORKLINE_RUNNER_SHA256 in .env to the trusted 64-character build digest. The adapter refuses a mismatch before provisioning and checks the transfer again. The controller uploads its bytes to the guest and reads them back before activation.

The second artifact is a mounted service directory containing the launcher, recorder and the locked production dependencies in recorder/package-lock.json. Build on a compatible Docker host. Choose a registry accessible to your worker and replace the example reference. Push only to a registry you control.

```sh
export RECORDER_IMAGE=registry.example.com/your-project/forkline-recorder:3
docker buildx build --platform linux/amd64 --target recorder --tag "$RECORDER_IMAGE" --push .
```

Use the resulting immutable digest in the cluster config. The QA host built both Docker targets. A private registry on 127.0.0.1 served the exported service directory from inside Ubuntu. It occupied about 19 MiB after separating its dependency tree from the dashboard.

```toml
[[cluster.guest_services]]
name = "xorath-recorder"
image = "registry.example.com/your-project/forkline-recorder@sha256:REPLACE_WITH_DIGEST"
command = ["/service/launch"]
hooks = ["before-capture", "after-start-from-point", "after-wake"]
```

Check the installer plan with `virtax-install up cluster.toml --dry-run`. Apply it to the dedicated cluster, then check `vx node list` and `vx guest-service get xorath-recorder`. The guest base image in .env.example supplies /bin/sh and /usr/local/bin/node. A service mount alone does not supply those executables. A missing dependency caused an early attempt to return an empty hook acknowledgement. Wait for the service to initialize before capture.

### Authorize an experiment

Copy .env.example to a private .env file, restrict its permissions and supply the API endpoint and key. The chosen key needs permission for the SDK operations in src/virtax.ts. Use a dedicated project. Set the upper hourly cost in cents, a session budget in cents and FORKLINE_ALLOW_VIRTAX=yes. Replace the image digest only with a compatible immutable image. A local macOS binary cannot run in a Linux guest.

```sh
chmod 600 .env
source ./.env
npm run cluster
FORKLINE_INDEX=999999 FORKLINE_DELTA=-1 npm run cluster
npm run cluster -- --bench
```

Each successful CLI command writes a fresh evidence-UUID.json. Verify with `npm run verify -- evidence-UUID.json`. Input environment variables are convenient for this CLI reproduction. Use the UI Custom form for a private choice. The investigator receives a minimal environment in either path. Start the console with the same exported variables for a live runtime selector.

**Budget semantics.** The dashboard holds half the configured hourly upper bound for each job and charges that full reservation to its internal PostgreSQL ledger on settlement. The ledger uses one shared virtax account, with its initial cap and any lower configured cap enforced. The CLI checks that one run can be reserved but has no persistent spending ledger. Both use a 25-minute execution signal. Some SDK operations and cleanup may outlast the signal. The execution quota applies separately. Real billing includes idle hosts and infrastructure outside the controller. Set a provider-side expiry and check actual billing.

### Recovery

The first cluster event prints an exact fl-UUID label. In the dashboard it is also written to fl_audit. The controller makes up to three cleanup attempts and checks machines, points, disks and networks. It never retries a timed trial to improve a result.

```sh
npm run inventory -- fl-REPLACE_WITH_SESSION_UUID
```

After confirming the listed resources belong to the interrupted run and work has stopped, the same scoped command with `--remove` removes them when live access is enabled. A settlement above its reservation blocks further allocations and preserves the hold. Inspect any outstanding fl_allocations against the provider ledger before releasing held funds. Host teardown is separate. The test host has already been removed.


## Repeating the QA run

The first-read protocol measures a new guest reading the CSV for the first time. The verified-input protocol first runs sha256sum on that guest. Its timing includes opening and processing the entire CSV again, then writing the sorted aggregate. Full trial timing starts before provisioning the fork and ends after retirement and output verification. No speed claim applies to cluster installation or cold source boot.

```sh
FORKLINE_IO=cold FORKLINE_SEED=731042 npm run cluster -- --bench
FORKLINE_IO=cold FORKLINE_SEED=220127 npm run cluster -- --bench
FORKLINE_SEED=731042 npm run cluster -- --bench
```

Run one campaign at a time. The limit is 46 full trials. Parent A needs 42 because it is already the G2 control. Both protocols reserve ten validation executions.

### Disposable fault lab

Use a fresh worker, private controller database, approved live variables and the exact Linux runner. The operator must own the control endpoint. The test assumes QEMU user networking with the outer host's loopback visible as 10.0.2.2. Serve a file called ready containing the single line forkline-ok from an otherwise empty directory on the outer host with `python3 -m http.server 5260 --bind 127.0.0.1 --directory health`. The Ubuntu controller must have /usr/bin/busybox statically linked. The adapter opens no inbound public port. The network check uses ICMP only between its three own VMs. Its HTTP probe targets this dedicated endpoint.

```sh
export FORKLINE_LAB=isolated
npm run build
npm run initcheck
npm test
node --import tsx scripts/faults.ts
bash scripts/stack.sh node --import tsx scripts/recovery.ts
```

The fault suite makes private forks, removes the recorder from one disposable guest and invalidates one test Point. The recovery test starts its own controllers on loopback port 4339 and terminates one abruptly. Run it with no other controller attached to its database. The recovery test requires a dedicated, empty project. Use a fresh database for a repeat. After it finishes, run the live console separately on 4317 and execute `node --import tsx scripts/live-ui.mjs` on a machine with Playwright Chromium and loopback access. An SSH local forward to 127.0.0.1 is sufficient. Captures and exported JSON go in .runtime/live. Keep API credentials on the controller.

### Offline QA

Run `npm run qa` to validate saved observations and recompute the statistics. Run `npm run verify -- evidence/qa/virtax-custom.json` for the live UI proof. The QA files are public-safe records from the dedicated test project. Keep newly generated private case exports outside version control until reviewed.

For the second verified-input campaign and the two additional boundary checks, run the following from the same isolated controller. Run one command at a time.

```sh
FORKLINE_SEED=220127 npm run cluster -- --bench
FORKLINE_INDEX=500000 FORKLINE_DELTA=-1 npm run cluster
FORKLINE_INDEX=999999 FORKLINE_DELTA=1 npm run cluster
python3 scripts/check-tamper.py
```

The tamper test changes a trial phase and an answer in a temporary copy. It expects both validators to reject the changes. File manifests detect accidental changes relative to a trusted copy. They carry no provider signature.

## Boxd organization control and remaining budget

The provider check uses two **existing organizations you administer** and one disposable, private machine in the first organization. No permanent organization creation is part of the test suite. The archived run used separate five-minute member credentials scoped to the two organizations under one authorized account. Supply credentials through the CLI or a private environment, never as command arguments or in the repository.

1. In the owner context, record that the test fixture is running. List machines in its region and read this private fixture by ID. Save a SHA-256 digest of the fixture ID with the time.
2. From the other organization, first confirm a successful region list. Check that the private fixture is absent. Read the same controlled ID and name using the ordinary Boxd machine detail command. Only a resource-level denial counts. Authentication, transport and quota errors invalidate the control.
3. Revoke each disposable credential, verify its absence from the corresponding key list, restore the original CLI context and recheck the fixture. Record only booleans, timestamps, the fixture digest and the denial category. Do not export keys, user identities, machine details or account listings.

The application control uses the isolated recovery suite above. It first accumulates real settled reservations. It starts its own controller with a lower effective session cap that would admit an empty account, then tries a valid request above the remaining balance and a foreign project selector. The before and after snapshots include the ledger, number of allocations, job count, and machine, disk, Point and network counts. The recovery suite expects positive rates, sufficient starting budget for at least two jobs plus half a reservation, and an empty dedicated project.

## End-to-end scheduling

Use the same isolated test host and variables as the QA suite. These commands incur provider costs. Each starts live Virtax machines and writes batch JSON in the working directory. Do not attach a second controller or another benchmark to the same worker during timing. The previous results must be moved out of the working directory before repeating the same command.

```sh
export FORKLINE_LAB=isolated
export FORKLINE_IO=verified
npm run e2e -- pairs
npm run e2e -- cold
npm run e2e -- pooled
npm run verify -- batch-pooled-1.json
```

- **pairs** runs two independent orders. Each order restores 20 guests from a single freshly captured Point. Each pair compares two serial jobs against two simultaneous jobs, reversing the order on alternating pairs.
- **cold** performs four independent ten-job runs at widths 1, 2, 2, 1. Each includes creation and teardown of its own source and Point. The host, operating system and registry caches may persist between runs.
- **pooled** performs two ten-job groups at width two, sharing one Point within the invocation. Each job retains its own boot disk and network. No Point survives the command.

The controller counts up to two active jobs per group, stops admitting work on error and waits for active cleanup before closing the session. The standard strategy screen stays serial because running different algorithms together would introduce interference. Quota reservations in the web application do not apply to CLI jobs. The CLI retains its per-invocation configuration checks and a timeout for each source. Use a disposable project with provider expiry.

To inspect the shipped evidence without a live cluster, run `npm run audit:e2e` after `npm ci`. The Python audit is also available with `python3 scripts/check-e2e.py`. The evidence directory is an archive. New CLI outputs are private by default and never added to that archive automatically.

## Championship Edition

Use `npm run setup` from a clean checkout for the local console. This runs `npm ci` and replaces the checkout’s installed dependency directory. To reproduce the automated check without starting an interactive session, run `npm run setup -- --check`. This leaves private PostgreSQL and Redis running. Run `npx playwright install chromium` and `bash scripts/ci-browser.sh` with port 4329 free to test the console and offline replay. Stop these stores with `bash scripts/stop.sh` when finished. On Debian systems with versioned PostgreSQL directories, ensure the directory printed by `pg_config --bindir` is on PATH. The [workflow](../.github/workflows/verify.yml) runs without Boxd credentials. The deployment job receives GitHub Pages permissions only after verification succeeds on the upstream main branch.

The checked-in [jury replay](../demo/index.html) is generated from the archived evidence with `npm run jury`. It has no external dependencies at runtime. The source template expects an injected data block. Use the generated file for demonstrations. `npm run qa` repeats the data verification and checks the generated file byte for byte. The receipts are unsigned. Verify all digests against a trusted copy.

For live browser evidence, use the isolated lab on port 4317, with `FORKLINE_LAB=isolated`, the approved live variables and Chromium installed. Run `node --import tsx scripts/live-branches.mjs` from the same lab. This incurs real VM charges. It watches the browser for all four restore acknowledgements and compares their machine prefixes to the exported proof. Its screenshots and JSON stay under .runtime/branches.

To repeat the two-machine read controls, run `python3 scripts/boxd-scope.py --region fra FIRST_TEST_MACHINE SECOND_TEST_MACHINE` with two distinct running fixtures you control. It mints two tokens scoped to one machine apiece, each lasting 120 seconds. The test checks direct metadata reads only. Use no real tenant data. No commands are run inside a guest with these tokens.

A separate human-user test would require two independently authenticated CLI profiles belonging to consenting testers. Confirm that both can read their own fixtures first. Each tester should list their own fleet and attempt read-only lookups of the other private test fixture by ID and name. Repeat each positive check after the other lookups. Save only redacted outcomes. An expired session, connectivity error or failing positive control invalidates that trial.
