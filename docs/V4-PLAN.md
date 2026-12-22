# Counterfactual Debugger 4.0
Build a CLI for a pipeline maintainer comparing two implementations over the same JSONL stream. Use trusted, self-contained Node modules. Keep the existing dashboard and its lockfiles isolated. Deploy only to a disposable Boxd lab. No GitHub push or contest submission.
1. Run a shared baseline prefix, freeze at a record boundary and restore baseline, candidate and replay from one Virtax Point. Provide a local, explicitly labeled path.
2. Trace outputs and state per record. Compare logs and workspace files. Identify the first differing record including transient changes. Refuse unstable controls.
3. Sign with a private Ed25519 key held outside the guest. Verify using a separately trusted public key. Check altered data, failures and cleanup.
4. Ship one-command examples and a reproducible test matrix. Require node --test under debugger, real Virtax runs, a clean inventory and unchanged main and 3.1 tag.
