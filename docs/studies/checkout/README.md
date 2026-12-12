# Checkout and payment recovery

[Baseline](baseline.png) · [Grouped](recall.png) · [Baseline source](baseline.dgm) · [Grouped source](recall.dgm)

The Storefront submits an order. The Checkout API assigns its key. The payment provider charges the card. A timeout triggers a delayed status lookup. That lookup can confirm payment, confirm a decline, or escalate an unknown result.

Both diagrams share all ten components, eleven directed links, wording, roles and reading direction. The grouped version adds three named stages and highlights the Status worker. Only timeouts enter the middle stage. The hypothesis is that grouping helps people recall the recovery path. The extra bends and taller layout may make direct outcomes harder to trace.

## Questions and scoring key

Present one variant per person at native size. Hide the diagram before asking the questions. Award one point per row for the complete answer, accepting equivalent wording. Record immediate and delayed recall separately. No human responses have been collected.

| Question | Required answer |
| --- | --- |
| Which component sets the order key? | Checkout API |
| What follows a timeout, and how long does it wait? | Retry queue, 30 seconds |
| What does the Status worker do? | Looks up payment status using the order key |
| Where does an unknown result go? | Manual review |
| What happens on a decline, whether immediate or delayed? | Inventory releases the hold |
| Which two actions follow marking the order paid? | Order ledger stores the payment and Mailer sends a receipt |

## Visual checks

The CLI reported zero crossings and zero overlaps for both sources. Baseline scored 90.9 with seven bends. Grouped scored 87.1 with twelve bends. These are layout scores. Both PNGs use `--scale 1`.
