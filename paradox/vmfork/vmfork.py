"""Single-use, cooperative whole-machine fork. No provider key in this VM."""
import hashlib
import hmac
import json
import os
import random
import secrets
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

lock = threading.Lock()
resume = threading.Event()
state = {"phase": "starting"}
token = Path("immortal").read_text()
listener = None


class Server(HTTPServer):
    allow_reuse_address = True


class Control(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, status, payload):
        data = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if self.path != "/control" or not hmac.compare_digest(
            self.headers.get("Authorization", ""), "Bearer " + token
        ):
            return self.send(403, {})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            require(0 < length < 32768)
            message = json.loads(self.rfile.read(length))
            with lock:
                reply = dispatch(message)
            self.send(200, reply)
        except (ValueError, KeyError, TypeError):
            self.send(409, {"error": "invalid operation for this fork phase"})


class Public(Control):
    def do_POST(self):
        self.send(405, {})

    def do_GET(self):
        if self.path != "/health":
            return self.send(404, {})
        self.send(200, self.server.view)


def require(condition):
    if not condition:
        raise ValueError("invalid state")


def expose(view):
    global listener
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        # Resolve the address selected by this VM's private route. Send no packet.
        sock.connect(("10.64.0.1", 53))
        address = sock.getsockname()[0]
    require(address.startswith("10."))
    listener = Server((address, 18401), Public)
    listener.view = view
    threading.Thread(target=listener.serve_forever, daemon=True).start()


def dispatch(m):
    op, phase = m["op"], state["phase"]
    if op == "ping":
        return dict(state)
    if op == "source":
        require(phase == "parked" and "source" not in state)
        state["source"] = m["machine"]
        expose({"machine": state["source"], "phase": phase})
    elif op == "drain":
        require(phase == "parked" and listener is not None)
        listener.shutdown()
        listener.server_close()
        state["phase"] = "drained"
    elif op == "hook":
        require(phase == "drained")
        moment = m["moment"]
        if moment == "before-capture":
            return {"phase": phase, "commitment": state["commitment"]}
        require(moment in ("after-start-from-point", "after-wake"))
        state["phase"] = "clone" if moment == "after-start-from-point" else "sealed"
    elif op == "assign":
        require(phase == "clone" and state["source"] != m["machine"])
        require(0 <= m["index"] < state["count"])
        require(len(bytes.fromhex(m["seed"])) == 32)
        random.seed(bytes.fromhex(m["seed"]))
        state.update(phase="resuming", index=m["index"], machine=m["machine"],
                     nonce=random.getrandbits(128).to_bytes(16, "big").hex(),
                     resume_ns=str(time.monotonic_ns()))
        resume.set()
    elif op == "publish":
        require(phase == "proposed" and m["machine"] == state["machine"])
        require(m["receipt"] == state["receipt"])
        expose({"machine": m["machine"], "phase": "published", "receipt": m["receipt"],
                "result": state["result"]})
        state["phase"] = "published"
    else:
        raise ValueError()
    return dict(state)


def vmfork(n, *, checkpoint=None):
    """Park the calling Python frame and return one assigned index per restored VM."""
    require(2 <= n <= 8 and state["phase"] == "starting")
    marker = secrets.token_hex(32)
    pid = os.getpid()
    start = time.monotonic_ns()
    # This PRNG is deliberately cloned as a negative control. Application RNG is reseeded.
    inherited = random.Random(secrets.token_bytes(32))
    state.update(phase="parked", count=n, pid=pid, start_ns=str(start),
                 checkpoint=checkpoint, commitment=hashlib.sha256(marker.encode()).hexdigest())
    channel = Server(("127.0.0.1", 18400), Control)
    threading.Thread(target=channel.serve_forever, daemon=True).start()
    resume.wait()
    with lock:
        require(os.getpid() == pid and state["phase"] == "resuming")
        state.update(phase="running", marker=marker,
                     inherited=str(inherited.getrandbits(96)), resumed_pid=os.getpid())
        return state["index"]


def win(proposal):
    """Offer one result. Only the external validator can point the service port."""
    with lock:
        require(state["phase"] == "running")
        receipt = hashlib.sha256(json.dumps(proposal, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()
        state.update(phase="proposed", result=proposal, receipt=receipt)
    threading.Event().wait()
