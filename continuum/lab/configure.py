from fleet import P, send, remote, pathlib, check
import tarfile

here = pathlib.Path(__file__).parent
for n in "abc":
    check(n)
with tarfile.open(P / "cluster.tgz", "w:gz") as z:
    for name in ("configure.sh", "cluster.toml", "pool.sh"):
        z.add(here / name, arcname=name)
send("c", P / "cluster.tgz", "/tmp/xorath/cluster.tgz")
print(
    remote(
        "c", """cd /tmp/xorath; ./inner 'tar xzf - -C lab' <cluster.tgz; ./inner 'bash lab/configure.sh'"""
    ).decode()
)
