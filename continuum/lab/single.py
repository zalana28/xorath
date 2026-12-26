"""Prepare the existing v9.3 single-worker lab for fault campaigns."""

import tarfile, pathlib
from fleet import remote, check, send, P

root = pathlib.Path(__file__).resolve().parents[2]
check("c")
with tarfile.open(P / "one.tgz", "w:gz") as z:
    for name in (
        "paradox/lab/launch.sh",
        "paradox/lab/prepare.sh",
        "paradox/lab/install.sh",
        "immortal/recorder",
        "resurrection/lab/host.sh",
    ):
        z.add(
            root / name, arcname=name, filter=lambda member: None if "node_modules" in member.name else member
        )
send("c", P / "one.tgz", "/tmp/xorath/one.tgz")
print(
    remote(
        "c",
        """cd /tmp/xorath; tar xzf one.tgz
# Give the sparse guest volume room to grow outside the 16 GiB tmpfs.
sed -i '/^qemu-img resize/i mv "$f" /var/tmp/xr10-root.img; f=/var/tmp/xr10-root.img' paradox/lab/launch.sh
bash resurrection/lab/host.sh >provision.log 2>&1
./inner 'cd lab; source ./env; ./vx node list; curl -fsS http://127.0.0.1:12379/health'
""",
    ).decode()
)
