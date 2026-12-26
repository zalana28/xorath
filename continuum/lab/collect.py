"""Fetch just the event stream and receipts, with an independently checked transfer digest."""

import hashlib, tarfile, re, sys
from fleet import P, remote, fetch, require


def collect(name, suffix="final"):
    require(re.fullmatch("x[a-z0-9]{3,18}", name) and re.fullmatch("[a-z0-9-]+", suffix), "unsafe name")
    folder = P / "copied" / name
    folder.mkdir(parents=True, exist_ok=True)
    inner = f"cd lab/xr/runs; test -d {name} && tar czf - {name}"
    path = "/tmp/xorath/" + name + "-" + suffix + ".tgz"
    checksum = remote("c", f"cd /tmp/xorath; ./inner '{inner}' >{path}; sha256sum {path}").decode().split()[0]
    target = folder / (suffix + ".tgz")
    fetch("c", path, target)
    require(hashlib.sha256(target.read_bytes()).hexdigest() == checksum, "transfer mismatch")
    out = folder / suffix
    out.mkdir(exist_ok=True)
    with tarfile.open(target, "r:gz") as z:
        for f in z:
            if f.isdir():
                continue
            require(
                f.isfile() and re.fullmatch(name + r"/[a-z0-9-]+\.jsonl?", f.name),
                "unexpected archive member",
            )
            (out / f.name.split("/")[1]).write_bytes(z.extractfile(f).read())
    (out / "transfer.sha256").write_text(checksum + "\n")
    return out


if __name__ == "__main__":
    print(collect(*sys.argv[1:]))
