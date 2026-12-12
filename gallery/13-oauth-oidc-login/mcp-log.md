# 13-oauth-oidc-login: MCP session

Every tool call made to build this diagram, with the server responses (links elided).

## diagram_check

```
quality 100/100 · 6 nodes · 14 edges · 0 crossings · 1217×924px
```

## diagram_create (246 tokens of source)

```
id: xcH4sY0GaPqm2Ih2O6JuqQ
version: 04ew32g65bj
expires: 2026-12-12T00:40:48.000Z
view (anyone with this link): <link>
scene (for @scribex/web): <link>
excalidraw: <link>
quality 100/100 · 6 nodes · 14 edges · 0 crossings · 1217×924px
```

## diagram_patch: add pkce and nonce (105 tokens of patch vs 288 tokens for the full source)

```
~ bff -.-> browser: 302 to /authorize (state, nonce, code_challenge)
~ bff -> token: POST code + code_verifier + client secret
~ token -.-> bff: id_token, access_token, refresh_token
+ note pkce right of bff: PKCE binds the code to this login attempt [after=bff->browser]
+ note verify right of bff: verify id_token: signature, iss, aud, nonce [after=token->bff]
```

```
version: 2fjsojdm0xs
applied:
+ pkce: PKCE binds the code to this login attempt [note, after=bff->browser, pin=bff, side=right]
+ verify: verify id_token: signature, iss, aud, nonce [note, after=token->bff, pin=bff, side=right]
~ bff -.-> browser: 302 to /authorize (state, nonce, code_challenge)
~ bff -> token: POST code + code_verifier + client secret
quality 100/100 · 8 nodes · 14 edges · 0 crossings · 1216×1094px
```

## diagram_patch: silent refresh and highlight (51 tokens of patch vs 320 tokens for the full source)

```
+ bff -> token#2: refresh_token grant (after 10 min)
+ token -.-> bff#2: new access_token, rotated refresh_token
~ bff -> token [highlight]
~ token -.-> bff [highlight]
```

```
version: 1a8kvh01lhy
applied:
~ bff -> token [highlight]
~ token -.-> bff [highlight]
+ bff -> token#2: refresh_token grant (after 10 min)
+ token -.-> bff#2: new access_token, rotated refresh_token
quality 100/100 · 8 nodes · 16 edges · 0 crossings · 1216×1208px
```

## diagram_history

```
[
 {
  "key": "0mxjmpzgy0000mcp",
  "version": "1a8kvh01lhy",
  "ops": 12,
  "msg": "silent refresh and highlight"
 },
 {
  "key": "0mxjmpzg20000mcp",
  "version": "2fjsojdm0xs",
  "ops": 11,
  "msg": "add pkce and nonce"
 },
 {
  "key": "0mxjmpzff0000mcp",
  "version": "04ew32g65bj",
  "ops": 52,
  "msg": "create"
 }
]
```
