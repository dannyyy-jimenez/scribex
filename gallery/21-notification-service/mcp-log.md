# 21-notification-service: MCP session

Every tool call made to build this diagram, with the server responses (links elided).

## diagram_check

```
quality 92.5/100 · 7 nodes · 6 edges · 0 crossings · 1064×368px
```

## diagram_create (140 tokens of source)

```
id: -fXnEoeqzouVwJiRTiKauQ
version: 0vh7y83yeri
expires: 2026-12-12T00:39:19.000Z
view (anyone with this link): <link>
scene (for @scribex/web): <link>
excalidraw: <link>
quality 92.5/100 · 7 nodes · 6 edges · 0 crossings · 1064×368px
```

## diagram_patch: push and sms channels (121 tokens of patch vs 254 tokens for the full source)

```
group queues {
  + pushq: Push queue | high, normal, low [infra]
  + smsq: SMS queue | high, normal, low [infra]
}
group workers {
  + push: Push worker | token bucket per app [compute]
  + sms: SMS worker | per-country limits [compute]
}
group providers {
  + apns: APNs, FCM [external]
  + twilio: Twilio [external]
}
+ napi -> pushq, smsq
+ pushq -> push -> apns
+ smsq -> sms -> twilio
```

```
version: 13ffko3n1vg
applied:
+ pushq: Push queue | high, normal, low [infra, group=queues]
+ smsq: SMS queue | high, normal, low [infra, group=queues]
+ push: Push worker | token bucket per app [compute, group=workers]
+ sms: SMS worker | per-country limits [compute, group=workers]
+ apns: APNs, FCM [external, group=providers]
+ twilio: Twilio [external, group=providers]
+ napi -> pushq
+ napi -> smsq
+ pushq -> push
+ push -> apns
+ smsq -> sms
+ sms -> twilio
quality 94.7/100 · 13 nodes · 12 edges · 0 crossings · 1096×504px
```

## diagram_patch: preferences tracking dlq (92 tokens of patch vs 362 tokens for the full source)

```
+ prefs: Preferences | opt-outs, quiet hours [db]
+ tmpl: Templates | i18n rendering [compute]
+ napi -> prefs: check
+ napi -> tmpl: render
+ tracker: Delivery tracking | sent, delivered, opened [db]
+ apns, ses, twilio -> tracker: status callbacks
+ dlq: Dead letter queue | retries exhausted [error]
+ push, email, sms -> dlq [error]
```

```
version: 09ydxttz538
applied:
+ prefs: Preferences | opt-outs, quiet hours [cylinder]
+ tmpl: Templates | i18n rendering [compute]
+ tracker: Delivery tracking | sent, delivered, opened [cylinder]
+ dlq: Dead letter queue | retries exhausted [error]
+ napi -> prefs: check
+ napi -> tmpl: render
+ apns -> tracker: status callbacks
+ ses -> tracker: status callbacks
+ twilio -> tracker: status callbacks
+ push -> dlq [error]
+ email -> dlq [error]
+ sms -> dlq [error]
quality 84.8/100 · 17 nodes · 20 edges · 3 crossings · 1512×720px
```

## diagram_history

```
[
 {
  "key": "0mxjmo2ua0000mcp",
  "version": "09ydxttz538",
  "ops": 24,
  "msg": "preferences tracking dlq"
 },
 {
  "key": "0mxjmo2th0000mcp",
  "version": "13ffko3n1vg",
  "ops": 24,
  "msg": "push and sms channels"
 },
 {
  "key": "0mxjmo2sz0000mcp",
  "version": "0vh7y83yeri",
  "ops": 28,
  "msg": "create"
 }
]
```
