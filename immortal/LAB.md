# Reproducing the Boxd lab

Use a disposable x86-64 host with nested KVM. The collected runs used four independent Frankfurt hosts, each with 8 vCPUs and 32 GiB, and a nested Ubuntu 26.04.1 guest running kernel 7.0.0-48-generic. Each cluster runs entirely inside its own nested guest. There is no cross-cluster replication.

## Private network and storage

Start the nested guest with 20 GiB RAM, eight vCPUs and a 60 GiB system disk. The QEMU user network used the following option. SSH and the Ingress test path stay on the outer machine's loopback.

```text
-netdev user,id=n,hostfwd=tcp:127.0.0.1:2231-:22,hostfwd=tcp:127.0.0.1:31415-:31415
```

From the outer host, make an SSH reverse forward into the nested guest. Use a dedicated key and verify the host identity first. Keep it open during the run.

```sh
ssh -N -o ExitOnForwardFailure=yes -p 2231 -R 127.0.0.1:31416:127.0.0.1:31415 ubuntu@127.0.0.1
```

A controller request to port 31416 therefore enters Virtax through the external side of the nested guest's port 31415. The service binds the data endpoint to its private VM interface, with the control endpoint on loopback. The test reserves a TCP port from the **ports** range. Use this configuration only inside a private lab. The same port on a publicly addressed installation could expose the test service. Every trial network denies outbound traffic.

## Service image and cluster

Build the service bundle with Docker BuildKit from this directory.

```sh
docker build --target recorder --output type=local,dest=./runs/bundle recorder
```

Publish the resulting service directory as a Linux amd64 OCI image containing /service/launch and its adjacent Node modules. The guest provides /usr/local/bin/node. Use a registry accessible from the worker and pin the published digest. The reference labs used a registry bound only to the nested node's loopback on port 5000. The service directory includes the existing recorder dependency lock for Virtax 0.1.16.

Use the matching Virtax installer and single-node example. The nested guest address was 10.0.2.15 on ens3, the resolver was 10.0.2.3 and the storage allocation was 34 GiB. Add the following guest service to the cluster configuration, substituting the actual digest.

```toml
[[cluster.guest_services]]
name = "xorath-recorder"
image = "127.0.0.1:5000/forkline@sha256:YOUR_DIGEST"
command = ["/service/launch"]
hooks = ["before-capture", "after-start-from-point", "after-wake"]
```

Check the installer dry run and bring up the cluster. Require healthy control, worker and ingress nodes. Confirm port 31415 is unused. On the nested machine, configure VIRTAX_API and VIRTAX_API_KEY privately using the operator credentials. Never add the installer state directory to this repository.

```sh
export VIRTAX_IMAGE=docker.io/library/node@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
export FORKLINE_ALLOW_VIRTAX=yes FORKLINE_LAB=isolated
export IMMORTAL_PORT=31415 IMMORTAL_UPSTREAM=31416 IMMORTAL_GATEWAY=18172
```

Both Virtax port and reverse-forward endpoint are configurable. Match them to your private forwarding rule. IMMORTAL_GATEWAY is the stable client endpoint on the nested node. If omitted, the OS assigns a port once per incident. The Virtax backend is intentionally private.

## Live console

Use a dedicated lab account. Do not share the console or forward it to a public interface. These commands allocate resources when the operator presses Run incident. Open the printed address locally or through a private SSH tunnel using the same loopback port. A per-process token, host and origin checks protect the launch action.

```sh
npm ci --ignore-scripts --omit=optional
node console.mjs evidence/a/model 18707
```

Select a profile and **Kill the healer** to exercise a controller death. The page shows guest samples as branches finish. Inspect the verified result once the lab has released its resources. The live result is unsigned. The browser automation test requires Playwright and Chromium and launches a real incident. Invoke it with the console stopped and Playwright installed in a parent directory or on NODE_PATH.

```sh
node live-browser.cjs
```

## Reproduce the benchmark

The CPU model and revision are pinned in model.json. The model command downloads the weights explicitly. Generate once per cluster. Inspect all generated expressions and transcripts in runs/model. No inference is timed as part of the recovery loop.

```sh
npm ci --ignore-scripts
mkdir -p runs
node model.mjs runs/coder.gguf
node generate.mjs runs/coder.gguf runs/model
node live.mjs runs/model runs/series 10 1
```

The last two arguments are count and starting seed. Use starts 1, 11 and 21 on three independent clean clusters. To reproduce without inference, pass evidence/a/model instead of runs/model to live.mjs. The normal schedule kills the promotion worker on seeds congruent to 1 modulo 3. Set IMMORTAL_CRASH to yes or no to override. A single synthetic producer waits 105 ms after each response. The client endpoint issues a 202 after journaling. It does not report a completed settlement.

For the additional negative controls, run on a fresh fourth cluster.

```sh
node drill.mjs runs/drill
```

The drill intentionally terminates its own allocation process and then intentionally causes a child run to exit with an error after all five plans fail. Check for the parent PASS line, drill.json and refused.json. The parent reopens the pending journal and verifies every accepted row.

## Teardown

Use a distinct private output directory on a trusted disk. For a stopped batch, rerun the exact same command and directory to reconcile recorded scopes before allocating another base image. An exclusive run lock prevents overlap within the directory. Never start two controllers on the same Virtax port. If an interrupted run has pending acknowledgements, keep its queue.sqlite and any WAL files for inspection. A fresh batch does not settle messages from abandoned runs.

The controller removes ports, machines, Points, disks and networks in its own randomized immortal label scope and asserts empty lists. Verify fresh-cluster inventory after the batch with vx machine list, vx point list, vx disk list, vx network list and vx port list. Copy only the receipts and sanitized logs out of the private lab. Keep job credentials, cloud state and model weights out of version control. Decommission only the dedicated disposable hosts.

## Kill four consecutive promotion controllers

Use a fresh directory. With the pinned GGUF weights and CPU runtime installed, run the mixed fault directly. The controller reads both deployed modules with machine.fs.read, checks their hashes against the guest and includes three observed failing probes in each generation request. The raw proposals and observed input are saved under the private scope directory.

```sh
IMMORTAL_MATRIX=yes node live.mjs runs/coder.gguf runs/fresh 1 5
```

This intentionally kills four successive **promotion** workers at the demotion, route, network audit and activation boundaries. The fifth discovers the committed writer. It never repeats the activation. The supervisor, client and allocation state survive. The matrix is a separate stress test. Do not include its timing in the original batch distribution.

### Separate the gateway from the nested controller

For this single-incident test, copy only edge.mjs and storage.mjs to the outer Boxd machine. Use a private directory and Node.js 24.24+. Create a key file once with mode 0600 and copy it privately to the nested node. This example only prints the keys into the file. Keep this file outside the repository.

```sh
umask 077
node -e 'process.stdout.write(JSON.stringify({user:crypto.randomUUID(),admin:crypto.randomUUID()}))' > key
node edge.mjs journal.sqlite key 31419 31415
```

In a second terminal on the outer host, establish another private forward to the nested node. Keep the original forwarding connection for controller probes.

```sh
ssh -N -o ExitOnForwardFailure=yes -p 2231 -R 127.0.0.1:31419:127.0.0.1:31419 ubuntu@127.0.0.1
```

On the nested machine, run the following with the private key path substituted.

```sh
IMMORTAL_MATRIX=yes IMMORTAL_EDGE_KEY=/path/to/key IMMORTAL_GATEWAY=31419 \
  node live.mjs runs/coder.gguf runs/outside 1 5
```

Use a new journal and a new gateway process for each isolated synthetic seed. The client sends payment POSTs and individual GETs to one loopback address. The gateway has separate client and administrative credentials. A privileged flush forwards journal entries to the active Virtax port. A pending read returns 202 and the received payload. A committed read requires a verified response from the active guest. If the backend cannot be confirmed, the gateway returns pending. The client is rate-limited, uses sequential synthetic IDs and reads a sample every eight inserts. The node hosting the gateway also hosts the nested VM. No physical host failure was injected. Stop only your own test listeners and tunnels when done.
