import subprocess, tarfile
from fleet import P, remote, send, check, ThreadPoolExecutor, pathlib

here = pathlib.Path(__file__).parent
subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", str(P / "install")], check=True)
hosts = "".join(f"{n}={(P / n / 'ip').read_text().strip()}\n" for n in "abc")


def boot(n):
    check(n)
    d = P / n
    (d / "hosts").write_text(hosts + f"role={n}\nnum={11 + 'abc'.index(n)}\n")
    with tarfile.open(d / "boot.tgz", "w:gz") as z:
        for f in [here / "boot.sh", here / "switch.py", d / "hosts", P / "install.pub"] + (
            [P / "install"] if n == "c" else []
        ):
            z.add(f, arcname=f.name)
    send(n, d / "boot.tgz", "/tmp/xorath/boot.tgz")
    remote(n, "cd /tmp/xorath; tar xzf boot.tgz; bash boot.sh")
    print(n, "booted", flush=True)


with ThreadPoolExecutor(3) as pool:
    list(pool.map(boot, "cab"))
