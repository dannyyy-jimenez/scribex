# 29-netflix-streaming: MCP session

Every tool call made to build this diagram, with the server responses (links elided).

## diagram_check

```
quality 89.2/100 · 18 nodes · 18 edges · 0 crossings · 1366×1096px
```

## diagram_create (365 tokens of source)

```
id: P2wVt5lqF7QLzxdI0l9LKg
version: 18h9s4gswzi
expires: 2026-12-12T00:50:21.000Z
view (anyone with this link): <link>
scene (for @scribex/web): <link>
excalidraw: <link>
quality 89.2/100 · 18 nodes · 18 edges · 0 crossings · 1366×1096px
```

## diagram_patch: add personalization (87 tokens of patch vs 460 tokens for the full source)

```
group aws {
  + reco: Personalization | rows, ranking [compute]
  + artwork: Artwork service | per-member images [compute]
  + search: Search [compute]
  + ab: A/B testing | allocation [compute]
  + evcache: EVCache | hot reads [db]
}
+ zuul -> reco, search
+ reco -> artwork
+ reco -> ab
+ reco -> evcache
```

```
version: 1g5ch5c4fuw
applied:
+ reco: Personalization | rows, ranking [compute, group=aws]
+ artwork: Artwork service | per-member images [compute, group=aws]
+ search: Search [compute, group=aws]
+ ab: A/B testing | allocation [compute, group=aws]
+ evcache: EVCache | hot reads [cylinder, group=aws]
+ zuul -> reco
+ zuul -> search
+ reco -> artwork
+ reco -> ab
+ reco -> evcache
quality 86.5/100 · 23 nodes · 23 edges · 0 crossings · 1825×1101px
```

## diagram_patch: billing and subtitles (49 tokens of patch vs 499 tokens for the full source)

```
group aws {
  + bill: Billing | subscriptions [compute]
}
group pipeline {
  + subs: Subtitles, dubs | timed text [compute]
}
+ profile -> bill: plan, status
+ inspect -> subs -> package
```

```
version: 0mtsf72m598
applied:
+ bill: Billing | subscriptions [compute, group=aws]
+ subs: Subtitles, dubs | timed text [compute, group=pipeline]
+ profile -> bill: plan, status
+ inspect -> subs
+ subs -> package
quality 86.1/100 · 25 nodes · 26 edges · 0 crossings · 2193×1108px
```

## diagram_history

```
[
 {
  "key": "0mxjn29g70000mcp",
  "version": "0mtsf72m598",
  "ops": 12,
  "msg": "billing and subtitles"
 },
 {
  "key": "0mxjn29ew0000mcp",
  "version": "1g5ch5c4fuw",
  "ops": 20,
  "msg": "add personalization"
 },
 {
  "key": "0mxjn29e10000mcp",
  "version": "18h9s4gswzi",
  "ops": 73,
  "msg": "create"
 }
]
```
