# Fleet telemetry

[Baseline](baseline.png) · [Grouped](grouped.png)

Both diagrams have the same nine components, labels, roles and eight edges. The second adds numbered stage boundaries and highlights the validator, where valid and invalid records diverge. The change in group geometry also lengthens the path to the aggregator. This comparison tests the combined design.

Show one version per participant at the same text size. Hide it before asking the questions. Record immediate and delayed answers separately. Award one point for each fully correct answer.

| Question | Answer key |
|---|---|
| Which measurements come from which sources? | Vehicles send GPS positions and depots send fuel readings. |
| Which component accepts both streams? | The MQTT gateway. |
| What does the validator check? | The schema. |
| Where do invalid records go and for how long? | Quarantine for 7 days. |
| Which two components receive valid records directly? | The aggregator and raw archive. |
| How long are valid raw records kept? | 90 days. |
| What time window does the aggregator use? | 5 minutes. |
| What does each downstream consumer do? | The dashboard shows fleet totals and the alert service flags low fuel. |
