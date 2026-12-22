# PHOENIX 6.0 · Boxd acceptance plan

An operator of a synthetic payments API needs to recover from incorrect persisted charges and new mispricing while taking writes. Preserve all v3–v5 trees. Use a temporary private Boxd KVM lab, Node 24, Virtax 0.1.16, SQLite WAL and loopback control. No production data, GitHub publication, external API keys or public listeners.

1. Generate separate source edits and a bounded reconciliation expression using a local coding model. Validate against independent examples and reject arbitrary statements. Require the new code and data correction to be necessary.
2. Use a durable coordinator journal and idempotency keys. Capture a failing service with state in RAM and on disk. Compare restart, code rollback, code repair, data reconciliation and joint repair on five concurrent restores per incident.
3. Audit exact rows and SQL integrity against an independent oracle. Test new writes on disposable transactions. Reconcile accepted writes after capture, fence writers and promote the actual winning VM. Verify a live route and rollback. Measure time and errors without an uptime promise.
4. Preserve the incident Point during the drill, test hibernation and read-only inspection, report per-guest metrics by RPC and explain every failure. Export portable signed receipts before removing temporary resources.
5. Target 20 independent incidents, 100 VM trials, 100,000 initial transactions and 10,000 queued during recovery per incident. Require zero lost acknowledged IDs, duplicate commits, bad totals and unsafe promotions. Check offline verification, negative tests and clean inventories.

Proof commands are npm test, node verify.mjs and node live.mjs in phoenix. Compare the final diff with 9cc7b16. Report unsupported operations and any departures from this plan.

## Execution details

Each lab performs its own first inference after detection and capture. Repeated trials reuse the candidate on new ledgers. A sixth restore tests repeatability and serves as the standby. A separate two-restore fault drill tests automatic rollback when the target is behind. Use node drill.mjs runs/stale.json for that drill. The laboratory uses Virtax TCP Ingress through a QEMU loopback forward and a trusted SSH reverse tunnel. Guest RPC is unary. The report reads signed recordings offline. The journal accepts batches during trials, with no continuous availability claim.
