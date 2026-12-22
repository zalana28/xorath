"""Cross-check the receipts without using the JavaScript fixture or verifier."""
from hashlib import sha256
from pathlib import Path
import json


def load(path):
    return json.loads(Path(path).read_text())


def digest(value):
    if not isinstance(value, str):
        value = json.dumps(value, separators=(",", ":"))
    return sha256(value.encode()).hexdigest()


legacy = digest("|".join(
    f"{k},{k % 2000 + 400},5,7,{k % 2000 + 402}" for k in range(1, 169001)
))


def price(row, policy, fixed=False):
    key, amount, rebate = row[:3]
    q, r = divmod(amount, policy["unit"])
    fee = q
    if policy["mode"] == "ceil" and r:
        fee += 1
    if policy["mode"] == "round" and 2 * r >= policy["unit"]:
        fee += 1
    if fixed:
        fee = 3
    return [key, amount, rebate, fee, amount + fee - rebate]


def invoice(key, seed, policy, fixed=False):
    amount = (key * 7919 + seed * 127) % 999989 + 1
    rebate = (key * 13 + seed) % min(213, amount + 1)
    return price([key, amount, rebate], policy, fixed)


def state(policy, fresh=0):
    n = policy["id"]
    tail = [invoice(169001 + i, n + 100, policy, (i+n) % 13 == 0)
            for i in range(1000)]
    tail.extend(invoice(170001 + i, 77, policy) for i in range(fresh))
    return digest([legacy, digest(tail)])


machines = set()
samples = 0


def check(t, policy):
    global samples
    assert t["machine"] not in machines
    machines.add(t["machine"])
    assert len(t["observed"]) == 128
    samples += len(t["observed"])
    new = all(price(row, policy) == row for row in t["observed"])
    old = t["after"]["digest"] == state(policy)
    return old and new


root = Path("evidence")
for path in sorted(root.glob("*/race-*.json")):
    r = load(path)
    p = r["policy"]
    eligible = [check(t, p) for t in r["trials"]]
    assert eligible == [not t["reasons"] for t in r["trials"]]
    assert (r["winner"] is None) == (not any(eligible))
    if any(eligible):
        assert eligible[r["winner"]]
    if p["id"] <= 6:
        follow = load(path.parent / f"learned-{p['id']}.json")
        assert check(follow["trial"], p)
        assert follow["audit"]["digest"] == state(p)

loss = load(root / "loss.json")
terms = load(next(root.glob("moon/race-2-*.json")))["policy"]
for role in ("primary", "standby"):
    assert check(loss[role]["reply"], terms)
for event in ("written", "mirror", "takeover", "final"):
    a = loss[event]["after"]
    assert a["digest"] == state(terms, a["count"] - 170000)
assert loss["final"]["after"]["count"] == 170000 + len(loss["accepted"])
assert [k for k, _ in loss["accepted"]] == list(range(170001, 170100))
assert len(machines) == 62 and samples == 7936
print(f"Verified {len(machines)} distinct restores, {samples} probe results, "
      "99 fresh payment IDs and four ledger digests.")
