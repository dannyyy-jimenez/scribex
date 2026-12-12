# 17-cicd-pipeline: MCP session

Every tool call made to build this diagram, with the server responses (links elided).

## diagram_check

```
quality 96.7/100 · 7 nodes · 7 edges · 0 crossings · 456×895px
```

## diagram_create (154 tokens of source)

```
id: lPQocM6BHMBKw1tRZhu9Qw
version: 057rzt9x8nm
expires: 2026-12-12T00:39:18.000Z
view (anyone with this link): <link>
scene (for @scribex/web): <link>
excalidraw: <link>
quality 96.7/100 · 7 nodes · 7 edges · 0 crossings · 456×895px
```

## diagram_patch: staging and canary (82 tokens of patch vs 220 tokens for the full source)

```
- argo -> prod
group cd {
  + staging: Staging | e2e tests [infra]
  + canary: Canary | 5% traffic [infra]
  + analysis: Canary analysis | error rate, p99 [compute]
}
+ argo -> staging: deploy
+ staging -> canary: approved
+ canary -> analysis
+ analysis -> prod: healthy
```

```
version: 0jbh4xa1n4s
applied:
+ staging: Staging | e2e tests [infra, group=cd]
+ canary: Canary | 5% traffic [infra, group=cd]
+ analysis: Canary analysis | error rate, p99 [compute, group=cd]
- argo -> prod
+ argo -> staging: deploy
+ staging -> canary: approved
+ canary -> analysis
+ analysis -> prod: healthy
quality 95.7/100 · 10 nodes · 10 edges · 0 crossings · 456×1293px
```

## diagram_patch: automatic rollback (22 tokens of patch vs 240 tokens for the full source)

```
+ rollback: Rollback | previous image [error]
+ analysis -> rollback: SLO breach [error]
```

```
version: 1rch4y9f20a
applied:
+ rollback: Rollback | previous image [error]
+ analysis -> rollback: SLO breach [error]
quality 95.2/100 · 11 nodes · 11 edges · 0 crossings · 502×1293px
```

## diagram_history

```
[
 {
  "key": "0mxjmo28u0000mcp",
  "version": "1rch4y9f20a",
  "ops": 4,
  "msg": "automatic rollback"
 },
 {
  "key": "0mxjmo2830000mcp",
  "version": "0jbh4xa1n4s",
  "ops": 17,
  "msg": "staging and canary"
 },
 {
  "key": "0mxjmo27n0000mcp",
  "version": "057rzt9x8nm",
  "ops": 30,
  "msg": "create"
 }
]
```
