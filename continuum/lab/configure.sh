#!/usr/bin/env bash
# Runs only in C. Reach the other inner kernels on the dedicated second NIC.
set -euo pipefail
umask 077
cd "$HOME/lab"
test "$(cat role)" = c
for x in 11 12 13;do
  ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=5 ubuntu@192.168.72.$x 'hostname; test -c /dev/kvm; sudo -n true'
done
for x in 11 12; do
  ssh ubuntu@192.168.72.$x "sudo ip addr replace 192.168.72.$((x+10))/24 dev ens4"
done
if ! test -e /var/tmp/xr10-pool;then sudo bash pool.sh;fi
./virtax-install up cluster.toml --dry-run >dry.log 2>&1
./virtax-install up cluster.toml >up.log 2>&1
for x in 11 12 13;do
  ssh ubuntu@192.168.72.$x 'umask 077; cd lab; cat >api-key; cat > env <<EOF
export PATH="\$HOME/tools/bin:\$PATH"
export VIRTAX_API=192.168.72.13 VIRTAX_API_KEY="\$(cat \$HOME/lab/api-key)"
export FORKLINE_ALLOW_VIRTAX=yes FORKLINE_LAB=isolated
EOF' <.virtax-state/api-key
done
source ./env
./vx node list
