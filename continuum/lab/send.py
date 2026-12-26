"""Send only sources and the existing pinned SDK lock to a prepared lab."""

from fleet import P, pathlib, ThreadPoolExecutor, remote, send, sys
import tarfile

root = pathlib.Path(__file__).resolve().parents[2]
tar = P / "app.tgz"
with tarfile.open(tar, "w:gz") as z:
    for name in ("package.json", "package-lock.json"):
        z.add(root / "resurrection" / name, arcname=name)
    for name in (
        "checkout/src/decide.mjs",
        "postgres/src/lab.mjs",
        "resurrection/journal.mjs",
        "continuum/src",
    ):
        z.add(root / name, arcname=name)


def install(n):
    send(n, tar, "/tmp/xorath/app.tgz")
    remote(
        n,
        """cd /tmp/xorath
./inner 'set -eu; cd lab; export PATH="$HOME/tools/bin:$PATH"; mkdir -p xr; cd xr; tar xzf -
if [ ! -d node_modules/virtax ];then npm ci --no-fund --no-audit --ignore-scripts; fi
node -e "require.resolve(\\"virtax\\")" || node --input-type=module -e "import(\\"virtax\\")"' <app.tgz""",
    )
    print(n, "synced", flush=True)


with ThreadPoolExecutor(3) as pool:
    list(pool.map(install, sys.argv[1:] or "abc"))
