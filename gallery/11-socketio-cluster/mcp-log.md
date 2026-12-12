# 11-socketio-cluster: MCP session

Every tool call made to build this diagram, with the server responses (links elided).

## diagram_check

```
quality 99.8/100 · 5 nodes · 5 edges · 0 crossings · 440×536px
```

## diagram_create (124 tokens of source)

```
id: 94yq7t9uhesMQF_pDLEeAQ
version: 01jix2k2k8v
expires: 2026-12-12T00:40:30.000Z
view (anyone with this link): <link>
scene (for @scribex/web): <link>
excalidraw: <link>
quality 99.8/100 · 5 nodes · 5 edges · 0 crossings · 440×536px
```

## diagram_patch: sticky sessions and third node (47 tokens of patch vs 158 tokens for the full source)

```
~ lb: Load balancer | sticky sessions (cookie)
group cluster {
  + n3: Node 3 | rooms: chat:7 [compute]
}
+ lb -> n3
+ n3 <-> pubsub
```

```
version: 0v1iu3kh3n8
applied:
~ lb: Load balancer | sticky sessions (cookie)
+ n3: Node 3 | rooms: chat:7 [compute, group=cluster]
+ lb -> n3
+ n3 <-> pubsub
quality 90.5/100 · 6 nodes · 7 edges · 0 crossings · 616×536px
```

## diagram_patch: emit from rest api (70 tokens of patch vs 228 tokens for the full source)

```
+ api: Order service | REST API [compute]
+ emitter: Redis emitter | @socket.io/redis-emitter [api]
+ api -> emitter: io.to("chat:42").emit()
+ emitter -> pubsub: publish
+ note on pubsub: every broadcast is published once and delivered to each node's local room members
```

```
version: 0oc3o5nzmm7
applied:
+ api: Order service | REST API [compute]
+ emitter: Redis emitter | @socket.io/redis-emitter [api]
+ note1: every broadcast is published once and delivered to each node's local room members [note, pin=pubsub]
+ api -> emitter: "io.to(\"chat:42\").emit()"
+ emitter -> pubsub: publish
quality 94.1/100 · 9 nodes · 9 edges · 0 crossings · 825×643px
```

## diagram_history

```
[
 {
  "key": "0mxjmplfv0000mcp",
  "version": "0oc3o5nzmm7",
  "ops": 9,
  "msg": "emit from rest api"
 },
 {
  "key": "0mxjmplen0000mcp",
  "version": "0v1iu3kh3n8",
  "ops": 9,
  "msg": "sticky sessions and third node"
 },
 {
  "key": "0mxjmple10000mcp",
  "version": "01jix2k2k8v",
  "ops": 22,
  "msg": "create"
 }
]
```
