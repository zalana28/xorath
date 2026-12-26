# XØRATH 10 · CONTINUUM

## Goal
Let a customer recover one quoted checkout across the loss of an entire Boxd machine. Restore the same PostgreSQL work on a different Virtax worker. Give a reviewer an independently checkable trail from the original cut to the final HTTP response.

## Context and boundaries
- Build on v9.3.0 (974b06f). Keep its source, evidence, release, public links and verifier intact. Use a new branch. Run only synthetic data on new private labs with expiring timers and local custody of evidence.
- One conditional etcd transaction is the authoritative external effect. No real charges, TCP migration, or claim about atomicity between arbitrary stores. A request interrupted before a recoverable cut may end with an explicit refusal. An acknowledged order must survive. Never equate a dropped response with a refusal.
- Operator decides implementation, test seeds and private lab topology. No public release or contest entry in this operation.

## Build and evidence gates
1. U2 feasibility first. Test one captured Point on a second Boxd host, record actual placement, readiness, guest state and dependencies. Hold full failover claims until source deletion is verified.
2. U1. One recovery path for live and injected failures. Durable identities, ownership fences on mutation, reconstruct pending branches and winners, reject ambiguity, idempotent receipt and cleanup.
3. U2. Verify host loss after a durable cut, six sessions, original writer and 20,000 correct rankings, eight branches and one decision. Target ten independent source deletions. Include the commit-to-client response gap.
4. U3. Compare disk-only boot and Point resume from identical disk cuts over ten pairs. Preserve native control limits.
5. U4. 100 seeded, observed faults across brokers, controllers, branches and winners, with both safety and forward progress checks, exact failure reports and cleanup inventories.
6. U6. Challenge the old live owner before and after the new owner's commit. Keep both processes' evidence. Journal service interruption was measured. A network partition remains unverified.
7. U5. Reuse the same engine with a second PostgreSQL migration example. Reproduce from a clean copy.

## Verification
Run bash scripts/judge-v10.sh and bash scripts/judge-v93.sh from a clean checkout. Compare the final Boxd inventory to the initial inventory. Record the observed limits and failures, including any missing coverage. If a gate fails, isolate it, retry with a justified change, and continue independent work without weakening the gate.

## Design decisions from the gate
- The first isolated Boxd triple could not form a network. Use an explicit private fleet label without sandbox isolation for cooperating nodes. C runs a switch for the second nested NIC, an NVMe/TCP target using a fresh sparse loop disk, and an external buyer. Each machine runs a control member and a peer-authenticated etcd member. Workers A and B use separate addresses from control.
- Pin completion is observed on the destination. A successful API call alone is insufficient. The first probe stopped its source. Full loss tests instead pause the source, so its VM still occupies A at deletion. C remains a single shared dependency.
- Sync the guest filesystem before capture. The initial cold twin had a partly unwritten configuration and failed to start. A failed cold start is never scored as a lost session.
- Use single-worker labs for process and guest fault repetition. The multi-host evidence has its own denominator. Observe HTTP disconnection from outside the broker and reissue the same request ID. Pause only test checkpoints, never substitute expected replies.
