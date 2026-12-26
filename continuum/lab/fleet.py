"""Operator-side Boxd guardrails. Credentials stay with the official local CLI."""

import json, os, pathlib, re, secrets, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor

P = pathlib.Path(os.environ["XR_FLEET"]).resolve()
REGION = "fra"


def box(*args, timeout=300, output=None):
    return subprocess.run(
        ["boxd", *args], check=True, timeout=timeout, stdout=output or subprocess.PIPE
    ).stdout


def put(path, data):
    tmp = path.with_suffix("." + secrets.token_hex(8) + ".new")
    tmp.write_text(json.dumps(data, indent=2) + "\n")
    tmp.replace(path)


def read(path):
    return json.loads(path.read_bytes())


def require(cond, msg):
    if not cond:
        raise RuntimeError(msg)


def inventory():
    return json.loads(box("list", "--region", "all", "--json"))


def record(n):
    require(n in ("a", "b", "c"), "unknown role")
    return P / n


def identity(n):
    path = record(n)
    item = read(path / "machine.json")
    name = read(P / "plan.json")["name"] + "-" + n
    require(re.fullmatch(r"xr10-[0-9a-f]{10}-[abc]", name) and name == item["name"], "name mismatch")
    require(
        all(m.get("name") != name and m.get("id") != item["id"] for m in read(P / "before.json")),
        "pre-existing machine",
    )
    return item["id"], name


def check(n):
    i, name = identity(n)
    m = json.loads(box("machine", "get", i, "--region", REGION, "--json"))
    require(
        m["id"] == i
        and m["name"] == name
        and m["sharing"] == "private"
        and m["ssh_disabled"]
        and m["networks"] == read(P / "plan.json")["name"] + "priv"
        and m["vcpu"] == 8
        and m["delete_after"].startswith("in "),
        "unexpected machine or no TTL",
    )
    put(P / n / "current.json", m)
    return m


def remote(n, command, timeout=1000):
    i, _ = identity(n)
    return box(
        "machine",
        "exec",
        i,
        "--region",
        REGION,
        "--timeout",
        str(timeout),
        "--",
        "bash",
        "-lc",
        "set -euo pipefail; umask 077; " + command,
        timeout=timeout + 120,
    )


def send(n, src, dest):
    i, _ = identity(n)
    box("machine", "cp", "--region", REGION, str(src), i + ":" + dest)


def fetch(n, src, dest):
    i, _ = identity(n)
    box("machine", "cp", "--region", REGION, i + ":" + src, str(dest))


def create(n):
    plan = read(P / "plan.json")
    name = plan["name"] + "-" + n
    path = record(n)
    path.mkdir(mode=0o700)
    put(path / "born.json", int(time.time()))
    data = json.loads(
        box(
            "new",
            name,
            "--region",
            REGION,
            "--vcpu",
            "8",
            "--networks",
            plan["name"] + "priv",
            "--no-ssh",
            *(["--isolated"] if len(plan["roles"]) == 1 else []),
            "--delete-after",
            str(plan["minutes"]) + "m",
            "--auto-suspend-timeout",
            "0",
            "--auto-hibernate-timeout",
            "0",
            "--json",
        )
    )
    put(path / "machine.json", data)
    m = check(n)
    require(m["status"] == "running", "did not boot")
    ip = (
        remote(
            n,
            "test -c /dev/kvm; test ! -e /tmp/xorath; mkdir -m700 /tmp/xorath; ip -4 -o addr show dev eth0 | awk '{print $4}'|cut -d/ -f1",
        )
        .decode()
        .strip()
    )
    import ipaddress

    require(ipaddress.IPv4Address(ip).is_private, "expected a private underlay")
    (path / "ip").write_text(ip + "\n")
    print(n, "ready", m["delete_after"], flush=True)


def remove(n):
    m = check(n)
    p = P / n
    require((p / "collected").is_file(), "collect before removal")
    put(p / "final.json", m)
    put(
        p / "removed.json",
        json.loads(box("machine", "remove", m["id"], "--region", REGION, "--confirm", "--json")),
    )
    for _ in range(12):
        after = inventory()
        if all(v["name"] != m["name"] for v in after):
            break
        time.sleep(1)
    else:
        raise RuntimeError("still present")
    put(p / "after.json", after)
    put(p / "usage.json", json.loads(box("machine", "usage", m["id"], "--region", REGION, "--json")))
    print(n, "removal verified", flush=True)


def main():
    os.umask(0o077)
    cmd, *args = sys.argv[1:]
    if cmd == "new":
        minutes = int(args[0])
        require(10 <= minutes <= 180, "invalid timer")
        roles = args[1:] or ["a", "b", "c"]
        P.mkdir(mode=0o700)
        put(P / "before.json", inventory())
        put(P / "plan.json", {"name": "xr10-" + secrets.token_hex(5), "minutes": minutes, "roles": roles})
        with ThreadPoolExecutor(3) as pool:
            list(pool.map(create, roles))
    elif cmd == "check":
        for n in args or read(P / "plan.json")["roles"]:
            m = check(n)
            print(n, m["status"], m["delete_after"])
    elif cmd == "on":
        sys.stdout.buffer.write(remote(args[0], args[1]))
    elif cmd == "in":
        import shlex

        sys.stdout.buffer.write(
            remote(args[0], "cd /tmp/xorath; ./inner " + shlex.quote("set -e; cd lab; " + args[1]))
        )
    elif cmd == "put":
        send(*args)
    elif cmd == "get":
        fetch(*args)
    elif cmd == "remove":
        remove(*args)
    else:
        raise ValueError(cmd)


if __name__ == "__main__":
    main()
