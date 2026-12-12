# 14-stripe-payments-webhooks: MCP session

Every tool call made to build this diagram, with the server responses (links elided).

## diagram_check

```
quality 92.7/100 · 6 nodes · 6 edges · 0 crossings · 428×873px
```

## diagram_create (141 tokens of source)

```
id: qGC_A-phopa790em--NOfg
version: 0ncd4nerzq5
expires: 2026-12-12T00:39:31.000Z
view (anyone with this link): <link>
scene (for @scribex/web): <link>
excalidraw: <link>
quality 92.7/100 · 6 nodes · 6 edges · 0 crossings · 428×873px
```

## diagram_patch: fulfil from webhooks not redirects (100 tokens of patch vs 225 tokens for the full source)

```
group stripe {
  + events: Event delivery | retries 3 days [infra]
}
group merchant {
  + hooks: Webhook endpoint | verify signature [api]
  + queue: Job queue | at-least-once [infra]
  + fulfil: Fulfilment | ship order [compute]
}
+ api -> events: payment_intent.succeeded
+ events -> hooks: POST signed event
+ hooks -> queue: enqueue, 2xx fast
+ queue -> fulfil
```

```
version: 047i79ngnia
applied:
+ events: Event delivery | retries 3 days [infra, group=stripe]
+ hooks: Webhook endpoint | verify signature [api, group=merchant]
+ queue: Job queue | at-least-once [infra, group=merchant]
+ fulfil: Fulfilment | ship order [compute, group=merchant]
+ api -> events: payment_intent.succeeded
+ events -> hooks: POST signed event
+ hooks -> queue: enqueue, 2xx fast
+ queue -> fulfil
quality 86/100 · 10 nodes · 10 edges · 0 crossings · 937×1179px
```

## diagram_patch: idempotency (46 tokens of patch vs 256 tokens for the full source)

```
group merchant {
  + db: Orders DB | idempotency keys, event ids [db]
}
~ backend -> api: POST /payment_intents (Idempotency-Key)
+ fulfil -> db: mark paid once
```

```
version: 1trxi9jr4ih
applied:
+ db: Orders DB | idempotency keys, event ids [cylinder, group=merchant]
~ backend -> api: POST /payment_intents (Idempotency-Key)
+ fulfil -> db: mark paid once
quality 86.9/100 · 11 nodes · 11 edges · 0 crossings · 937×1344px
```

## diagram_history

```
[
 {
  "key": "0mxjmoc4e0000mcp",
  "version": "1trxi9jr4ih",
  "ops": 8,
  "msg": "idempotency"
 },
 {
  "key": "0mxjmoc3m0000mcp",
  "version": "047i79ngnia",
  "ops": 18,
  "msg": "fulfil from webhooks not redirects"
 },
 {
  "key": "0mxjmoc300000mcp",
  "version": "0ncd4nerzq5",
  "ops": 28,
  "msg": "create"
 }
]
```
