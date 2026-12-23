set -eu
cd /tmp/xorath
umask 077
exec >launch.log 2>&1
base=https://cloud-images.ubuntu.com/releases/26.04/release/
f=ubuntu-26.04-server-cloudimg-amd64.img
curl -fsSL --retry 3 -o "$f" "$base$f" & handle=$!
sudo apt-get update -qq
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends qemu-system-x86 qemu-utils cloud-image-utils >apt.log
wait $handle
echo "3deac6366b7ab3a2f0c60e96292362ec707ea245c8a5d3cbdff02f5afaa6f1c0  $f" | sha256sum -c -
ssh-keygen -q -t ed25519 -N '' -f innerkey
printf '#cloud-config\nssh_authorized_keys:\n  - %s\n' "$(cat innerkey.pub)" >cloud-config
cloud-localds seed.img cloud-config
qemu-img resize "$f" 60G
cat >inner <<'END'
#!/bin/bash
cd /tmp/xorath
exec ssh -o BatchMode=yes -o UserKnownHostsFile=known -o StrictHostKeyChecking=accept-new -o ConnectTimeout=5 -i innerkey -p 2231 ubuntu@127.0.0.1 "$@"
END
chmod 700 inner
sudo qemu-system-x86_64 -enable-kvm -cpu host -smp 8 -m 20G -drive file=$f,format=qcow2,if=virtio -drive file=seed.img,format=raw,if=virtio -netdev user,id=n,hostfwd=tcp:127.0.0.1:2231-:22,hostfwd=tcp:127.0.0.1:31415-:31415 -device virtio-net-pci,netdev=n -display none -serial file:boot.log -daemonize -pidfile boot.pid
for i in {1..45}; do if ./inner 'uname -r; ls -l /dev/kvm; mkdir -p lab; ip route' ; then break; fi; sleep 3;done
./inner "test -c /dev/kvm"
