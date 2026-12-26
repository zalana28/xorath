# XØRATH v10 · CONTINUUM

**The buyer has a $76.06 quote. The machine holding the open PostgreSQL transaction disappears. Can another machine finish the same checkout and issue exactly one receipt?**

[**Watch the v10 film · 1:40**](https://zalana28.github.io/xorath/continuum/watch/) · [**Read the v10 guide**](V10.md) · [**Inspect one recovery**](continuum/evidence/records/xloss10.json) · [**Verify offline**](#verify-offline) · [**Reproduce on Boxd**](continuum/README.md)

We removed the source machine in **10 separate Boxd trials** after a Virtax Point was pinned on the destination. All ten replacements recovered six live PostgreSQL sessions. Each explored eight possible discount combinations, found the one that honored the quote and recorded one order. When the broker stopped after committing but before replying, the buyer retried and received the same receipt.

[![XØRATH v10 CONTINUUM. Play the 100-second film about one lost host and one surviving order.](jury/continuum/poster.jpg)](https://zalana28.github.io/xorath/continuum/watch/)

**Jump to a scene** · [00:36 Source removed](https://zalana28.github.io/xorath/continuum/watch/#loss) · [00:40 Disk-only control](https://zalana28.github.io/xorath/continuum/watch/#disk) · [01:16 Buyer retries](https://zalana28.github.io/xorath/continuum/watch/#retry) · [Download MP4](https://zalana28.github.io/xorath/continuum/demo.mp4)

The film reconstructs the recorded events of `xloss10` with compressed timing. It includes English captions, selected synthetic narration from our earlier checkout film, an original score and output from the offline verifier.

## Why preserve a running VM?

A cold restart brought PostgreSQL back in all ten paired controls. What it lost was the work in flight.

| What survived or completed | Disk-only restart | Virtax Point |
| --- | ---: | ---: |
| Original PostgreSQL sessions | 0 | 6 |
| Waiting locks at inspection | 0 | 5 |
| Ranking rows after the transaction finished | 0 | 20,000 |

[Boxd](https://boxd.sh/) supplies three private machines with nested KVM. One runs the source, one takes over and one hosts storage and observes the buyer. [Virtax](https://github.com/boxd-sh/virtax) preserves the guest and opens eight writable branches from the same instant. [XØRATH](continuum/src/engine.mjs) checks the SQL results, replays the winner and allows one broker to record the receipt in the shared journal.

## Follow the evidence

- [**Nine interruptions, one checkout**](continuum/evidence/records/xdrill11.json) includes five distinct controller processes, two brokers, one branch and the winning VM. The [development log](continuum/evidence/development.json) keeps the earlier attempt that missed the controller count.
- [**122 measured requests**](V10.md#what-the-measurements-show) produced 118 single orders or approvals and four explicit refusals with no order. The series includes 100 single interruptions and ten source removals.
- [**A second use case**](continuum/evidence/records/xmigrate.json) tests three migration strategies against 20,000 amounts. Only one preserves every value.

## Verify offline

From the repository root, use Bash, Node.js 22+ and Python 3.10+. These commands read the recorded evidence locally. No cloud account, package installation or paid lab is needed.

```bash
bash scripts/judge-v10.sh
python3 -B continuum/audit.py --run xloss10
```

The first command audits the full series and runs the tests. The second walks through one source removal, the commit and the buyer's retry. To inspect the nine interruptions, replace `xloss10` with `xdrill11`.

**Scope** · The experiments use synthetic reservations and migrations. Shared storage, the observer and a journal majority survive source loss. The HTTP client reconnects. The records are operator-collected and can be checked locally. [Read the limits](V10.md#limits).

## Archive · v9.3 demo and video

[**Interactive demo · v9.3**](https://zalana28.github.io/xorath/) · [**Watch the 80-second video · v9.3**](https://zalana28.github.io/xorath/checkout/watch/) · [MP4 · v9.3](https://zalana28.github.io/xorath/checkout/demo.mp4) · [v9.3 guide](V9.3.md) · [v9.3.0 backup](https://github.com/zalana28/xorath/tree/v9.3.0)

Both show the earlier five-controller checkout on one host. The [v10 guide](V10.md) covers recovery on a different host.

Original XØRATH code is under [MIT](LICENSE). Third-party dependencies and assets retain their licenses.
