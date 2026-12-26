#!/usr/bin/env bash
# Dedicated Boxd host only. Reuse the byte-identical v8 Virtax installer and recorder.
set -euo pipefail
umask 077
cd /tmp/xorath
docker build --target recorder --output type=local,dest=svc immortal/recorder >build.log 2>&1 &
build=$!
curl -fsSL --retry 2 https://storage.googleapis.com/etcd/v3.6.5/etcd-v3.6.5-linux-amd64.tar.gz -o etcd.tgz
echo '66bad39ed920f6fc15fd74adcb8bfd38ba9a6412f8c7852d09eb11670e88cac3  etcd.tgz' | sha256sum -c -
tar xzf etcd.tgz --strip-components=1
nohup ./etcd --name xr9 --data-dir journal --listen-client-urls http://127.0.0.1:2379 --advertise-client-urls http://127.0.0.1:2379 --listen-peer-urls http://127.0.0.1:2380 --initial-advertise-peer-urls http://127.0.0.1:2380 --initial-cluster xr9=http://127.0.0.1:2380 >journal.log 2>&1 </dev/null &
echo $! >etcd.pid
bash paradox/lab/launch.sh
echo 'Inner kernel ready'
# Verify the exact installer before executing it.
sed 's|chmod +x virtax-install;|echo "e9e32f5685950a4cccb1d7f3c40d4b4e24fa4c996fde5c3f12d30b85f51a9e05  virtax-install" \| sha256sum -c -; chmod +x virtax-install;|' paradox/lab/prepare.sh >prepare.sh
bash prepare.sh
wait "$build"
tar czf - -C svc service | ./inner 'mkdir -p lab/svc; tar xzf - -C lab/svc'
./inner 'cat >lab/setup.sh;bash -e lab/setup.sh' <paradox/lab/install.sh
ssh -p 2231 -o BatchMode=yes -o UserKnownHostsFile=known -i innerkey -o ExitOnForwardFailure=yes -R 127.0.0.1:31416:127.0.0.1:31415 -R 127.0.0.1:12379:127.0.0.1:2379 -fN ubuntu@127.0.0.1
./inner 'curl -fsS http://127.0.0.1:12379/health'
