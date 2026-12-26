"""An authenticated three-member journal on the inner network."""

import subprocess, tarfile, os, secrets, sys
from fleet import P, remote, send, check, ThreadPoolExecutor

keys = P / "peer"

if not sys.argv[1:]:
    keys.mkdir(mode=0o700)
    os.chdir(keys)

    def ssl(*args):
        subprocess.run(["openssl", *args], check=True)

    ssl(
        "req",
        "-new",
        "-newkey",
        "ed25519",
        "-nodes",
        "-x509",
        "-keyout",
        "ca.key",
        "-out",
        "ca.crt",
        "-subj",
        "/CN=xr10-lab",
        "-days",
        "2",
    )

    def ip(n):
        return f"192.168.72.{11 + 'abc'.index(n)}"

    members = ",".join(f"{n}=https://{ip(n)}:2380" for n in "abc")
    token = secrets.token_hex(12)
    for n in "abc":
        d = keys / n
        d.mkdir()
        ssl(
            "req",
            "-new",
            "-newkey",
            "ed25519",
            "-nodes",
            "-keyout",
            f"{n}/peer.key",
            "-out",
            f"{n}/peer.csr",
            "-subj",
            "/CN=xr10-" + n,
        )
        (d / "ext").write_text(f"subjectAltName=IP:{ip(n)}\n")
        ssl(
            "x509",
            "-req",
            "-in",
            f"{n}/peer.csr",
            "-CA",
            "ca.crt",
            "-CAkey",
            "ca.key",
            "-CAcreateserial",
            "-out",
            f"{n}/peer.crt",
            "-days",
            "2",
            "-extfile",
            f"{n}/ext",
        )
        (d / "journal").write_text(f"""#!/usr/bin/env bash
set -eu
cd "$HOME/lab/journal"
exec ./etcd --name {n} --data-dir state --listen-client-urls http://127.0.0.1:2379 --advertise-client-urls http://127.0.0.1:2379 \\
 --listen-peer-urls https://{ip(n)}:2380 --initial-advertise-peer-urls https://{ip(n)}:2380 --initial-cluster {members} \\
 --peer-cert-file peer.crt --peer-key-file peer.key --peer-client-cert-auth --peer-trusted-ca-file ca.crt --initial-cluster-token {token} \\
 --heartbeat-interval 200 --election-timeout 2000
""")
        with tarfile.open(d / "peer.tgz", "w:gz") as z:
            for f in (keys / "ca.crt", d / "peer.key", d / "peer.crt", d / "journal"):
                z.add(f, arcname=f.name)


def start(n):
    check(n)
    send(n, keys / n / "peer.tgz", "/tmp/xorath/peer.tgz")
    remote(
        n,
        """cd /tmp/xorath
./inner 'set -eu; umask 077; mkdir lab/journal; cd lab/journal; tar xzf -
curl -fsSL --retry 3 https://storage.googleapis.com/etcd/v3.6.5/etcd-v3.6.5-linux-amd64.tar.gz -o etcd.tgz
echo "66bad39ed920f6fc15fd74adcb8bfd38ba9a6412f8c7852d09eb11670e88cac3  etcd.tgz" | sha256sum -c -
tar xzf etcd.tgz --strip-components=1
sudo systemd-run -q --unit=xr-journal --uid=ubuntu --property=Restart=on-failure /bin/bash "$PWD/journal"
for i in {1..24};do if ./etcdctl endpoint health >/dev/null 2>&1;then exit 0;fi;sleep 1;done; exit 1' <peer.tgz""",
    )
    print(n, "healthy", flush=True)


with ThreadPoolExecutor(3) as pool:
    roles = sys.argv[1:] or list("abc")
    list(pool.map(start, roles))
