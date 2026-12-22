# HTTP recovery validation · Boxd Frankfurt

**22 December 2026** · Disposable 8 vCPU / 32 GiB host · nested Ubuntu with KVM · Virtax 0.1.16 · Node 24.24.0 · NGINX 1.24.0

| Incident | Observation | Outcome |
|---|---|---|
| NGINX foreground process killed | HTTP 503 | Same command restarted in 852 ms |
| NGINX incompatible content | HTTP 200 with unexpected body | Stable directory served in 1,013 ms |
| SQLite notes | Healthy status, garbled Unicode | Legacy restart rejected, partial release failed canary, UTF-8 release confirmed twice |
| Webhook inbox | Truncated index, HTTP 503 | Journal replay confirmed twice, index rebuilt on next accepted write |
| Corrupted journal as well as index | Neither strategy safe | Both data files preserved, no promotion |
| Python HTTP server | Unexpected content | Manifest selected stable release without a code adapter |
| Late failure in a test server | Probation failed after route changed | Traffic returned to the healthy original |

NGINX observations measure injection to the successful response through the same endpoint. They are individual lab measurements. The local SQLite watchdog observed 18 successful reads of an unaffected note during detection and transition. That count does not establish continuous availability of every endpoint.

## Live VM outcomes

- SQLite used four restores from Point `pnt_1acb6afa06a2ac9ae9d2`. The original source VM retained its gateway port. Both original notes survived, SQLite reported integrity OK and the third note survived another application restart.
- Webhooks used three restores from Point `pnt_4881341d36b46a0ddcb9`. The original source rejected conflicting reuse of an event ID and acknowledged identical duplicates without writing again. A third event rebuilt the index. The original indexed reader restarted and returned all three events.
- Both source VMs were isolated test fixtures. The non-VM NGINX, Python and watchdog tests ran directly on the Boxd host. These seven new restores are separate from the previous 100-branch inventory experiment. That experiment was verified offline during this run.

## Evidence and boundaries

The [signed report](evidence/report.json) includes the two controller outputs, NGINX and SQLite watchdog receipts, and source fingerprints. Public key file SHA-256 is `8e3daad91623deee0fd3ab738cc21c812d88f16150df00348449584e3e93adf0`. The private key stayed on the local workstation. Independent trust requires a separately pinned key. The [test output](evidence/boxd-tests.txt) and [final inventory](evidence/inventory.txt) are unsigned supporting records.

All 20 service checks, 17 Multiverse regression tests and 11 Counterfactual Debugger tests passed on Boxd. No VM, Point, disk or network remained in the test cluster. The dedicated host was removed. The two existing hosts stayed hibernated.

This work validates single-host HTTP recovery and two application-specific storage contracts. It does not establish safe upgrades for arbitrary databases, concurrent multi-writer workloads, production credentials, external queues, or unattended production rollout. The original inventory Observatory continues to show its own run only.
