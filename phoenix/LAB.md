# Reproducing the Boxd lab

Use a disposable x86-64 host with nested KVM. The collected runs used two independent Frankfurt hosts, each with 8 vCPUs and 32 GiB, and a nested Ubuntu 26.04.1 guest running kernel 7.0.0-48-generic. Each cluster runs entirely inside its own nested guest. There is no cross-cluster replication.

## Private network and storage

Start the nested guest with 20 GiB RAM, six or eight vCPUs and a 60 GiB system disk. The QEMU user network used the following option. SSH and the Ingress test path stay on the outer machine's loopback.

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
export PHOENIX_PORT=31416
```

Follow [the live commands](README.md#run-the-live-experiment) on this nested machine. Keep the job directory private. The guest service sends commands through unary RPC to the local control process. The initial guest startup uses a file marker. The guest service must be trusted, as it controls the isolated workload.

## Teardown

Each experiment logs fresh scopes with the phoenix label. The controller releases ports, removes machines, Points, disks and networks with those labels and verifies the inventory. A base disk is reused within each batch and removed when the batch ends. On interruption inspect the printed scopes with the Virtax CLI. Only clean resources matching that run. Copy receipts out of the lab before removing your dedicated test host. Do not apply these setup steps to an existing production cluster.
