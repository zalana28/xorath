"""Finite-state exploration for two validated VMs on one host.
Epochs are quotiented to current/stale. Crash cycles collapse on durable state.
An admitted but dead VM may block progress. Never substitute another ledger.
"""
from collections import deque
from dataclasses import dataclass, replace

@dataclass(frozen=True)
class State:
    live: int = 3
    owner: int = 1
    route: int = 0
    bound: int = 0
    admission: int = 0
    open: int = 0
    accepted: int = 0
    exported: int = 0
    pending: bool = False
    stale: bool = False


def transitions(s):
    # Durable effects survive owner loss. A pending acknowledgement is volatile.
    yield "takeover", replace(s, stale=True, pending=False)
    if s.stale:
        yield "stale refused", s
    if s.pending:
        yield "ack", replace(s,pending=False)
    for vm in (1,2):
        if s.live & vm:
            yield "stop", replace(s,live=s.live ^ vm,open=s.open & ~vm, pending=False)
    if s.pending or not s.owner:
        return
    w=s.owner
    if not s.live & w:
        if not s.admission:
            other=s.live & -s.live
            yield "reselect", replace(s,owner=other,bound=0,pending=False)
        return
    if not s.bound:
        yield "publish",replace(s,bound=w,pending=True)
    elif s.route!=w:
        yield "route",replace(s,route=w,pending=True)
    elif not s.admission:
        yield "write permission",replace(s,admission=w)
    elif not s.open:
        yield "open",replace(s,open=w,pending=True)
    elif not s.accepted:
        yield "append",replace(s,accepted=w,pending=True)
    elif not s.exported:
        yield "export",replace(s,exported=w)
    elif s.live!=w:
        yield "release reserve",replace(s,live=w)


def explore():
    queue=deque([State()])
    seen=set(queue)
    edges=0
    actions=set()
    while queue:
        s=queue.popleft()
        for action,n in transitions(s):
            assert n.open in (0,1,2) and n.open & n.live==n.open
            if n.open:
                assert n.open==n.route==n.owner==n.admission==n.bound
            if s.accepted:
                assert s.accepted==n.accepted==n.admission==n.owner
            if s.admission:
                assert n.owner==s.admission
            if s.exported:
                assert n.exported==s.exported==s.accepted
            if action=="reselect":
                assert not (s.owner & s.live) and not s.admission
            if action=="stale refused":
                assert n==s
            edges+=1
            actions.add(action)
            if n not in seen:
                queue.append(n)
                seen.add(n)
    assert {s.exported for s in seen}=={0,1,2}
    assert {"stale refused","reselect","takeover","release reserve","append"} <= actions
    return dict(states=len(seen),transitions=edges,actions=len(actions))

if __name__=="__main__":
    print(explore())
