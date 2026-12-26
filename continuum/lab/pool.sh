#!/usr/bin/env bash
# Only a new sparse file in the disposable witness. No existing devices are used.
set -euo pipefail
test "$(hostname)" = xr-c
test ! -e /var/tmp/xr10-pool
ip -4 addr show dev ens4 | grep -q '192.168.72.13/'
modprobe nvmet-tcp
mountpoint -q /sys/kernel/config || mount -t configfs none /sys/kernel/config
umask 077
truncate -s 256G /var/tmp/xr10-pool
dev=$(losetup --find --show --sector-size 4096 /var/tmp/xr10-pool)
cd /sys/kernel/config/nvmet
sub=nqn.2026-12.dev.xorath:continuum
mkdir "subsystems/$sub"
for role in a b;do
  nqn=nqn.2026-12.dev.xorath:worker-$role
  mkdir "hosts/$nqn"
  ln -s "$PWD/hosts/$nqn" "subsystems/$sub/allowed_hosts/$nqn"
done
ns="subsystems/$sub/namespaces/1"
mkdir "$ns"
echo -n "$dev" > "$ns/device_path"
echo 786f7261-7468-4000-8000-000000000010 > "$ns/device_nguid"
echo 1 > "$ns/enable"
mkdir ports/1
echo tcp > ports/1/addr_trtype
echo ipv4 > ports/1/addr_adrfam
echo 192.168.72.13 > ports/1/addr_traddr
echo 4420 > ports/1/addr_trsvcid
ln -s "$PWD/subsystems/$sub" "ports/1/subsystems/$sub"
ss -Hlnt | grep '192.168.72.13:4420'
