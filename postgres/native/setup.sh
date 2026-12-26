#!/bin/bash
set -euo pipefail
mkdir -p isolated
cd isolated
sudo DEBIAN_FRONTEND=noninteractive apt-get -qq install -y --no-install-recommends criu liburing2 libpq5 >install.log 2>&1
apt-get download postgresql-18 postgresql-client-18
for f in *.deb;do dpkg-deb -x "$f" unpack;done
unpack/usr/lib/postgresql/18/bin/postgres --version
criu --version
sudo criu check >criu.check 2>&1 || tail -6 criu.check
