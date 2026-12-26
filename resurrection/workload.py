"""One-shot settlement. A quote lives across two processes and a Unix socket."""
from contextlib import closing
import hashlib
import json
import os
import secrets
import socket
import sqlite3
import sys
from pathlib import Path


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


def digest(value):
    return hashlib.sha256(compact(value)).hexdigest()


def dealer():
    # Simulate a non-replayable venue response. Only its commitment is durable.
    client, worker = socket.socketpair()
    pid = os.fork()
    if pid == 0:
        client.close()
        try:
            gross, fee = 10000 + secrets.randbelow(90001), 1 + secrets.randbelow(99)
            worker.sendall(digest([gross, fee]).encode() + gross.to_bytes(4, "big"))
            # The second part never entered the socket at the cut.
            if worker.recv(1) == b"!":
                worker.sendall(fee.to_bytes(2, "big"))
        finally:
            os._exit(0)
    worker.close()
    fingerprint = client.recv(64, socket.MSG_WAITALL).decode()
    assert len(fingerprint) == 64
    assert len(client.recv(4, socket.MSG_PEEK | socket.MSG_WAITALL)) == 4
    return pid, client, fingerprint


def collect(pid, client, fingerprint):
    gross = int.from_bytes(client.recv(4, socket.MSG_WAITALL), "big")
    client.sendall(b"!")
    fee = int.from_bytes(client.recv(2, socket.MSG_WAITALL), "big")
    client.close()
    assert os.waitpid(pid, 0) == (pid, 0)
    assert digest([gross, fee]) == fingerprint
    return [gross, fee]


def ledger(path, prefix):
    db = sqlite3.connect(path)
    db.execute("CREATE TABLE charges(tenant TEXT, ref TEXT, cents INTEGER)")
    db.commit()
    db.executemany("INSERT INTO charges VALUES (?,?,?)", prefix)
    return db


def rows(db):
    return [list(r) for r in db.execute("SELECT * FROM charges ORDER BY rowid")]


def charge(db, row, plan):
    tenant, ref, cents = row
    # Three independent policy decisions and an alternative legal implementation.
    if plan == 8:
        cur = db.execute("INSERT INTO charges SELECT ?,?,? WHERE NOT EXISTS "
                         "(SELECT 1 FROM charges WHERE tenant=? AND ref=?)",
                         (tenant, ref, cents, tenant, ref))
        if cur.rowcount:
            return 201
        old, = db.execute("SELECT cents FROM charges WHERE tenant=? AND ref=?",
                          (tenant, ref)).fetchone()
        return 200 if old == cents else 409
    query, args = "SELECT cents FROM charges WHERE ref=?", (ref,)
    if plan & 4:
        query += " AND tenant=?"
        args += (tenant,)
    match = db.execute(query, args).fetchone()
    if match and plan & 1:
        return 409 if plan & 2 and match[0] != cents else 200
    db.execute("INSERT INTO charges VALUES (?,?,?)", row)
    return 201


def settle(db, prefix, quote, plan):
    gross, fee = quote
    tenant, ref, cents = prefix[0]
    fill = [tenant, "settlement", gross - fee]
    tail = [[tenant, ref, cents], [tenant, ref, cents + 1],
            ["bravo", ref, cents], fill, fill]
    trace = []
    for row in tail:
        before, writes = rows(db), db.total_changes
        status = charge(db, row, plan)
        after = rows(db)
        trace.append(dict(input=row, status=status, before=digest(before), after=digest(after),
                          writes=db.total_changes - writes))
    db.commit()
    integrity = db.execute("PRAGMA integrity_check").fetchone()[0]
    return dict(quote=quote, trace=trace, rows=rows(db), integrity=integrity,
                transaction=db.in_transaction)


def replay(job, quote):
    receipts = []
    for plan in job["plans"]:
        with closing(ledger(":memory:", job["prefix"])) as db:
            receipts.append(digest(settle(db, job["prefix"], quote, plan)))
    return receipts


def payment(row, plan):
    from vmfork import require
    require(isinstance(row, list) and len(row) == 3)
    require(all(isinstance(x, str) and 0 < len(x) <= 80 for x in row[:2]))
    require(type(row[2]) is int and 0 < row[2] <= 10**9)
    db = sqlite3.connect("file:payments.db?mode=rw", uri=True)
    try:
        with db:
            db.execute("BEGIN IMMEDIATE")
            status = charge(db, row, plan)
            after = rows(db)
            report = dict(rows=len(after), digest=digest(after), writes=db.total_changes)
        return status, report
    finally:
        db.close()


def main():
    import time
    started = time.monotonic_ns()
    job = json.loads(Path("job.json").read_text())
    if sys.argv[1:] == ["restart"]:
        # The exact boot disk copied from the Point, mounted without VM memory.
        with closing(sqlite3.connect("file:payments.db?mode=rw", uri=True)) as db:
            persisted = rows(db)
        original = Path("quote.sha256").read_text()
        replacement = collect(*dealer())
        result = dict(committed=len(persisted), commitment=original,
                      replacement=replacement, digests=replay(job, replacement))
    elif sys.argv[1:] == ["replay"]:
        quote = json.load(sys.stdin)
        assert digest(quote) == Path("quote.sha256").read_text()
        result = dict(digests=replay(job, quote))
    else:
        from vmfork import vmfork, win
        prefix = job["prefix"]
        pid, client, commitment = dealer()
        Path("quote.sha256").write_text(commitment)
        db = ledger("payments.db", prefix)
        assert db.in_transaction
        os.sync()
        index = vmfork(len(job["plans"]), checkpoint=dict(
            dealer=pid, queued=4, quote=commitment, pending=len(rows(db)),
            transaction=db.in_transaction, prefix=digest(prefix)))
        assert db.in_transaction and rows(db) == prefix
        if index == job.get("fail"):
            raise RuntimeError("Injected importer crash")
        if index == job.get("slow"):
            time.sleep(2.2)
        quote = collect(pid, client, commitment)
        result = settle(db, prefix, quote, job["plans"][index])
        db.close()
        win(result, job["plans"][index], handler=("/pay", payment))
    result["elapsedUs"] = (time.monotonic_ns() - started) // 1000
    print(json.dumps(result))


if __name__ == "__main__":
    main()
