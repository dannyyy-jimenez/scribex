# 26-whatsapp-backend: MCP session

Every tool call made to build this diagram, with the server responses (links elided).

## diagram_check

```
quality 92.7/100 · 12 nodes · 12 edges · 0 crossings · 730×1019px
```

## diagram_create (254 tokens of source)

```
id: fJqfLZlF6dPvM8OOrkyQiw
version: 2eelemz4wr5
expires: 2026-12-12T00:49:38.000Z
view (anyone with this link): <link>
scene (for @scribex/web): <link>
excalidraw: <link>
quality 92.7/100 · 12 nodes · 12 edges · 0 crossings · 730×1019px
```

## diagram_patch: add media and calls (120 tokens of patch vs 365 tokens for the full source)

```
group media: Media [infra] {
  + upload: Media upload | encrypted blobs [api]
  + cdn: CDN | download by hash [infra]
}
group calls: Calls [infra] {
  + signal: Call signaling | offer, answer [api]
  + relay: Relay servers | TURN [infra]
}
group state {
  + blobs: Blob store | S3 [db]
}
+ lb -> upload
+ lb -> cdn
+ upload -> blobs
+ cdn -> blobs
+ gw -> signal: call offer
+ signal -> relay: allocate
```

```
version: 002jyg9v4ly
applied:
+ group media: Media [infra]
+ group calls: Calls [infra]
+ upload: Media upload | encrypted blobs [api, group=media]
+ cdn: CDN | download by hash [infra, group=media]
+ signal: Call signaling | offer, answer [api, group=calls]
+ relay: Relay servers | TURN [infra, group=calls]
+ blobs: Blob store | S3 [cylinder, group=state]
+ lb -> upload
+ lb -> cdn
+ upload -> blobs
+ cdn -> blobs
+ gw -> signal: call offer
+ signal -> relay: allocate
quality 80.8/100 · 17 nodes · 18 edges · 2 crossings · 1168×1202px
```

## diagram_patch: accounts groups keys and spam (161 tokens of patch vs 508 tokens for the full source)

```
group account: Accounts [compute] {
  + reg: Registration | phone + 6-digit code [api]
  + contacts: Contact sync | hashed numbers [compute]
}
+ sms: SMS gateway [external]
group chat {
  + spam: Spam detection | metadata only [compute]
  + groupsvc: Group service | admins, invites [compute]
}
group state {
  + groupsdb: Group membership [db]
  + keys: Key directory | prekey bundles [db]
  + profiles: Profiles | name, photo, about [db]
}
+ lb -> reg, contacts
+ reg -> sms
+ contacts -> profiles
+ router -> groupsvc: expand group
+ groupsvc -> groupsdb
+ router -> spam
+ gw -> keys: prekeys
```

```
version: 15mmc7ih2z2
applied:
+ group account: Accounts [compute]
+ reg: Registration | phone + 6-digit code [api, group=account]
+ contacts: Contact sync | hashed numbers [compute, group=account]
+ sms: SMS gateway [external]
+ spam: Spam detection | metadata only [compute, group=chat]
+ groupsvc: Group service | admins, invites [compute, group=chat]
+ groupsdb: Group membership [cylinder, group=state]
+ keys: Key directory | prekey bundles [cylinder, group=state]
+ profiles: Profiles | name, photo, about [cylinder, group=state]
+ lb -> reg
+ lb -> contacts
+ reg -> sms
+ contacts -> profiles
+ router -> groupsvc: expand group
+ groupsvc -> groupsdb
+ router -> spam
+ gw -> keys: prekeys
quality 80.9/100 · 25 nodes · 26 edges · 1 crossings · 1815×1370px
```

## diagram_history

```
[
 {
  "key": "0mxjn1cro0000mcp",
  "version": "15mmc7ih2z2",
  "ops": 34,
  "msg": "accounts groups keys and spam"
 },
 {
  "key": "0mxjn1cqq0000mcp",
  "version": "002jyg9v4ly",
  "ops": 26,
  "msg": "add media and calls"
 },
 {
  "key": "0mxjn1cq10000mcp",
  "version": "2eelemz4wr5",
  "ops": 51,
  "msg": "create"
 }
]
```
