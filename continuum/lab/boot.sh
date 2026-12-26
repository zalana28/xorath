#!/usr/bin/env bash
set -euo pipefail
umask 077
cd /tmp/xorath
source ./hosts
exec >boot-outer.log 2>&1
server=$c
if [[ $role == c ]]; then
  nohup python3 switch.py "$a" "$b" "$c" </dev/null >switch.log 2>&1 &
  echo $! >switch.pid
  server=127.0.0.1
fi
image=ubuntu-26.04-server-cloudimg-amd64.img
curl -fsSL --retry 3 -o "$image" "https://cloud-images.ubuntu.com/releases/26.04/release/$image" & get=$!
sudo apt-get update -qq
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends qemu-system-x86 qemu-utils cloud-image-utils >apt.log
wait $get
echo "3deac6366b7ab3a2f0c60e96292362ec707ea245c8a5d3cbdff02f5afaa6f1c0  $image" | sha256sum -c -
ssh-keygen -q -t ed25519 -N '' -f innerkey
printf '#cloud-config\nhostname: xr-%s\nssh_authorized_keys:\n  - %s\n  - %s\n' "$role" "$(cat innerkey.pub)" "$(cat install.pub)" >cloud-config
cloud-localds seed.img cloud-config
qemu-img resize "$image" 68G
cat >inner <<'END'
#!/bin/bash
cd /tmp/xorath
exec ssh -o BatchMode=yes -o UserKnownHostsFile=known -o StrictHostKeyChecking=accept-new -o ConnectTimeout=4 -i innerkey -p 2231 ubuntu@127.0.0.1 "$@"
END
chmod 700 inner
for i in {1..50}; do if timeout 2 bash -c "true >/dev/tcp/$server/23461";then break;fi;sleep 2;done
sudo qemu-system-x86_64 -enable-kvm -cpu host -smp 8 -m 19G \
 -drive file="$image",format=qcow2,if=virtio -drive file=seed.img,format=raw,if=virtio \
 -netdev user,id=n,hostfwd=tcp:127.0.0.1:2231-:22 -device virtio-net-pci,netdev=n \
 -netdev socket,id=mesh,connect="$server":23461 -device virtio-net-pci,netdev=mesh,mac=52:54:00:00:7a:"$num" \
 -display none -serial file:boot.log -daemonize -pidfile boot.pid
for i in {1..48};do if ./inner 'test -c /dev/kvm; uname -r; mkdir -p lab tools';then break;fi; sleep 2;done
./inner "set -e; test -c /dev/kvm; sudo ip link set ens4 up; sudo ip addr add 192.168.72.$num/24 dev ens4; ip -br a; echo '$role' > lab/role; df -h /"
if [[ $role == c ]];then
  ./inner 'umask 077; cat >~/.ssh/id_ed25519' <install
fi
./inner 'set -e; cd lab; sudo apt-get update -qq >apt.log 2>&1; sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends linux-headers-$(uname -r) dkms build-essential >apt2.log 2>&1; if [[ $(cat role) == c ]] && ! sudo modprobe nvmet-tcp;then sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq linux-modules-extra-$(uname -r) >extra.log 2>&1 || tail extra.log; fi' & apt=$!
tar czf - -C "$(dirname "$(dirname "$(readlink -f "$(which node)")")")" bin/node bin/npm lib/node_modules/npm | ./inner 'tar xzf - -C tools; ~/tools/bin/node --version'
./inner 'set -e; cd lab; curl -fsSL --retry 3 https://storage.googleapis.com/virtax-releases/releases/0.1.16/virtax-install-linux-x86_64 -o virtax-install; echo "e9e32f5685950a4cccb1d7f3c40d4b4e24fa4c996fde5c3f12d30b85f51a9e05  virtax-install"|sha256sum -c -; chmod +x virtax-install; curl -fsSLO --retry 3 https://storage.googleapis.com/virtax-releases/releases/0.1.16/vx-linux-x86_64.tar.gz; echo "92963e25355ef62ff145fd5f5410e37eb701dd61d85831b68660fced2aec7261  vx-linux-x86_64.tar.gz"|sha256sum -c -; tar xzf vx-linux-x86_64.tar.gz'
wait "$apt"
echo ready
