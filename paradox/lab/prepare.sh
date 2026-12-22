set -eu
cd /tmp/xorath
./inner 'mkdir -p lab tools;cd lab; sudo systemctl mask docker-registry.service; df -h .; sudo apt-get update -qq >apt.log 2>&1 && sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends linux-headers-$(uname -r) dkms build-essential docker-registry >apt2.log 2>&1' & apt=$!
./inner 'cd lab; curl -fsSL https://storage.googleapis.com/virtax-releases/releases/0.1.16/virtax-install-linux-x86_64 -o virtax-install; chmod +x virtax-install; ./virtax-install init --example single-node; ./virtax-install up --help |head -24; ssh-keygen -q -t ed25519 -N "" -f ~/.ssh/id_ed25519; cat ~/.ssh/id_ed25519.pub >>~/.ssh/authorized_keys; ssh -o StrictHostKeyChecking=accept-new ubuntu@10.0.2.15 true'
tar czf - -C "$(dirname $(dirname $(readlink -f $(which node))))" bin/node bin/npm lib/node_modules/npm | ./inner 'tar xzf - -C tools; ~/tools/bin/node --version'
wait $apt
