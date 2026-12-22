"""Continue an interrupted multi-tenant payment import inside a real VM."""
import json
import sqlite3
from pathlib import Path
from vmfork import vmfork, win

payload = json.loads(Path("job.json").read_text())
db = sqlite3.connect("payments.db")
db.execute("CREATE TABLE charges(tenant TEXT, reference TEXT, cents INTEGER)")
db.commit()
db.executemany("INSERT INTO charges VALUES (?,?,?)", payload["prefix"])
# The partial record, cursor and transaction remain live across the Point.
stream = open("tail.ndjson", "rb")
fragment = stream.read(payload["offset"])
offset = stream.tell()
assert fragment.endswith(b"\xc3") and db.in_transaction
index = vmfork(len(payload["plans"]), checkpoint={"offset": offset, "transaction": db.in_transaction})
assert stream.tell() == offset and db.in_transaction
tenant_scope, compare_amount, deduplicate = payload["plans"][index]
records = [json.loads(fragment + stream.readline())] + [json.loads(line) for line in stream]
outcomes = []
for tenant, key, cents in records:
    query = "SELECT cents FROM charges WHERE reference=?"
    args = (key,)
    if tenant_scope:
        query += " AND tenant=?"
        args += (tenant,)
    existing = db.execute(query, args).fetchone()
    if existing and deduplicate:
        outcomes.append(409 if compare_amount and existing[0] != cents else 200)
    else:
        db.execute("INSERT INTO charges VALUES (?,?,?)", (tenant, key, cents))
        outcomes.append(201)
db.commit()
assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
win({"outcomes": outcomes,
     "rows": db.execute("SELECT * FROM charges ORDER BY rowid").fetchall(),
     "cursor": stream.tell(), "transaction": db.in_transaction})
