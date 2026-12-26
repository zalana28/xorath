"""Cooperative Virtax barrier. Importing this module needs no files or credentials."""
import hmac
import json
import os
import secrets
import socket
import sqlite3
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

from workload import charge, compact, digest, rows

lock = threading.Lock()
resume = threading.Event()
state = {"phase": "starting"}
listener = None
policy = None


def require(condition):
    if not condition:
        raise ValueError("invalid operation for this fork phase")


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, code, data):
        payload = compact(data)
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def read(self):
        length = int(self.headers.get("Content-Length", "0"))
        require(0 < length < 32768)
        return json.loads(self.rfile.read(length))


class Control(Handler):
    def do_POST(self):
        if self.path != "/control" or not hmac.compare_digest(
                self.headers.get("Authorization", ""), "Bearer " + self.server.token):
            return self.send(403, {})
        try:
            payload = self.read()
            with lock:
                reply = dispatch(payload)
            self.send(200, reply)
        except (ValueError, KeyError, TypeError):
            self.send(409, {"error": "invalid operation for this fork phase"})


def payment(row, plan):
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


class Public(Handler):
    def do_GET(self):
        if self.path != "/health":
            return self.send(404, {})
        self.send(200, self.server.view)

    def do_POST(self):
        if self.path != "/pay" or self.server.plan is None:
            return self.send(405, {})
        try:
            status, data = payment(self.read(), self.server.plan)
        except (ValueError, TypeError):
            return self.send(400, {})
        self.send(status, {**self.server.view, **data})


def expose(view, plan=None):
    global listener
    address = os.getenv("XR_BIND")
    if not address:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect((os.getenv("XR_ROUTE_HINT", "10.64.0.1"), 53))
            address = sock.getsockname()[0]
    require(address == "127.0.0.1" or address.startswith("10."))
    server = HTTPServer((address, int(os.getenv("XR_GUEST_PORT", "18401"))), Public)
    server.view, server.plan = view, plan
    threading.Thread(target=server.serve_forever, daemon=True).start()
    listener = server


def dispatch(m):
    op, phase = m["op"], state["phase"]
    if op == "ping":
        return dict(state)
    if op == "source":
        require(phase == "parked" and "source" not in state)
        expose({"machine": m["machine"], "phase": phase})
        state["source"] = m["machine"]
    elif op == "drain":
        require(phase == "parked" and listener is not None)
        listener.shutdown()
        listener.server_close()
        state["phase"] = "drained"
    elif op == "hook":
        require(phase == "drained")
        if m["moment"] == "before-capture":
            return dict(phase=phase, commitment=state["commitment"])
        require(m["moment"] in ("after-start-from-point", "after-wake"))
        state["phase"] = "clone" if m["moment"] == "after-start-from-point" else "sealed"
    elif op == "assign":
        require(phase == "clone" and state["source"] != m["machine"])
        require(type(m["index"]) is int and 0 <= m["index"] < state["count"])
        require(len(bytes.fromhex(m["nonce"])) == 32)
        state.update(phase="resuming", index=m["index"], machine=m["machine"], nonce=m["nonce"])
        resume.set()
    elif op == "publish":
        require(phase in ("proposed", "published") and state["machine"] == m["machine"])
        require(state["receipt"] == m["receipt"] and state["nonce"] == m["nonce"])
        require(type(m["epoch"]) is int and m["epoch"] >= state.get("epoch", 1))
        if phase == "proposed":
            expose(dict(machine=m["machine"], phase="published", receipt=m["receipt"]), policy)
            state.update(phase="published", binds=1)
        state["epoch"] = m["epoch"]
    else:
        raise ValueError("unknown operation")
    return dict(state)


def vmfork(n, *, checkpoint):
    """One barrier per importer. Each machine gets a unique, broker-supplied nonce."""
    require(2 <= n <= 8 and state["phase"] == "starting")
    token = Path("immortal").read_text()
    require(len(token) >= 32)
    marker = secrets.token_hex(32)
    state.update(phase="parked", count=n, pid=os.getpid(), checkpoint=checkpoint,
                 commitment=digest(marker))
    channel = HTTPServer(("127.0.0.1", int(os.getenv("XR_CONTROL_PORT", "18400"))), Control)
    channel.token = token
    threading.Thread(target=channel.serve_forever, daemon=True).start()
    resume.wait()
    with lock:
        require(os.getpid() == state["pid"] and state["phase"] == "resuming")
        state.update(phase="running", marker=marker, resumed_pid=os.getpid())
        return state["index"]


def win(proposal, plan):
    """Only the broker may publish a selected proposal."""
    global policy
    with lock:
        require(state["phase"] == "running")
        policy = plan
        state.update(phase="proposed", result=proposal, receipt=digest(proposal))
    threading.Event().wait()
