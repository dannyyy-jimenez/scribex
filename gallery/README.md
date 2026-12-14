# Gallery: 40 diagrams built through the MCP server

Every diagram here was made the way an agent makes one: JSON-RPC calls to the dgm MCP server
(`diagram_check`, `diagram_create`, `diagram_patch`, `diagram_read`, `diagram_history`), with the SVG fetched
through the view link the server returns. Nothing was drawn by hand or laid out by the CLI.

The scenarios are real, well-known system designs: protocols, payment flows, chat and streaming backends,
marketplaces, Kubernetes. Each one follows [docs/DESIGN.md](../docs/DESIGN.md): semantic role colours,
`Title | description` labels, dashed groups for boundaries, and a reading direction chosen on purpose. Each PNG was
inspected, fixed and rebuilt until it read cleanly.

- 40 diagrams: 9 small, 17 medium, 9 large, 5 very large or dense.
- 13 diagrams were evolved: a small first version, then 26 `diagram_patch` calls in total. On average a
  patch cost 27% of the tokens of re-sending the full source at that point.
- Quality is the server's own score (0 to 100). Layout time is the median of five local runs of the layout engine.
  Tokens are o200k_base.

## Layout

```
NN-slug/
  steps/          inputs: 00-create.dgm, then NN-<message>.patch for evolved diagrams
  diagram.dgm     the canonical source, read back from the server after the last call
  diagram.svg     the SVG served by the view link
  diagram.png     the SVG rasterised at 2x
  mcp-log.md      every tool call and server response (the patch log for evolved diagrams)
  meta.json       counts, quality, layout time and token sizes
```

## Regenerate

```sh
pnpm install
(cd packages/mcp && npx wrangler dev --port 8802) &   # the same Worker that is deployed
pnpm tsx gallery/scripts/build.ts                       # or a prefix: build.ts 07 26
pnpm tsx gallery/scripts/index.ts                       # README.md and index.html
```

`build.ts` needs Playwright's Chromium for the PNGs. Set `DGM_MCP` to point it at another server.

Layout uses a soft time budget for crossing minimisation, so a slower or busier machine can produce a different
picture from the same source.

## Diagrams

Patch tokens list each `diagram_patch` call against the size of the final full source.

| # | Diagram | Kind | Complexity | Size | Quality | Layout ms | Source tokens | Patch tokens | Picture |
|---|---|---|---|---|---|---|---|---|---|
| 01 | [URL shortener](01-url-shortener/) | architecture / flow | small | 10 nodes, 9 edges | 90 | 3.1 | 193 | 62 + 68 + 27 vs 193 | <a href="01-url-shortener/diagram.png"><img src="01-url-shortener/diagram.png" width="220" alt="URL shortener"></a> |
| 02 | [DNS resolution for www.example.com](02-dns-resolution/) | sequence | small | 7 participants, 11 messages | 100 | 0.2 | 256 | - | <a href="02-dns-resolution/diagram.png"><img src="02-dns-resolution/diagram.png" width="220" alt="DNS resolution for www.example.com"></a> |
| 03 | [TCP and TLS 1.3 handshake](03-tcp-tls13-handshake/) | sequence | small | 5 participants, 9 messages | 100 | 0.3 | 205 | - | <a href="03-tcp-tls13-handshake/diagram.png"><img src="03-tcp-tls13-handshake/diagram.png" width="220" alt="TCP and TLS 1.3 handshake"></a> |
| 04 | [API rate limiter (token bucket)](04-rate-limiter/) | architecture / flow | small | 8 nodes, 7 edges | 89.7 | 3.6 | 166 | - | <a href="04-rate-limiter/diagram.png"><img src="04-rate-limiter/diagram.png" width="220" alt="API rate limiter (token bucket)"></a> |
| 05 | [E-commerce order lifecycle](05-order-state-machine/) | state machine | medium | 11 nodes, 13 edges | 87.7 | 4.8 | 211 | - | <a href="05-order-state-machine/diagram.png"><img src="05-order-state-machine/diagram.png" width="220" alt="E-commerce order lifecycle"></a> |
| 06 | [Feature flag platform](06-feature-flags/) | architecture / flow | small | 8 nodes, 7 edges | 95.6 | 4.6 | 179 | - | <a href="06-feature-flags/diagram.png"><img src="06-feature-flags/diagram.png" width="220" alt="Feature flag platform"></a> |
| 07 | [Git object model](07-git-internals/) | architecture / flow | medium | 12 nodes, 10 edges | 97.7 | 2.3 | 211 | - | <a href="07-git-internals/diagram.png"><img src="07-git-internals/diagram.png" width="220" alt="Git object model"></a> |
| 08 | [Ride lifecycle](08-ride-state-machine/) | state machine | small | 10 nodes, 13 edges | 88.7 | 2.4 | 219 | 110 + 32 vs 219 | <a href="08-ride-state-machine/diagram.png"><img src="08-ride-state-machine/diagram.png" width="220" alt="Ride lifecycle"></a> |
| 09 | [MCP tool call (Streamable HTTP)](09-mcp-client-server/) | sequence | medium | 5 participants, 13 messages | 100 | 0.1 | 214 | - | <a href="09-mcp-client-server/diagram.png"><img src="09-mcp-client-server/diagram.png" width="220" alt="MCP tool call (Streamable HTTP)"></a> |
| 10 | [Circuit breaker](10-circuit-breaker/) | state machine | small | 5 nodes, 6 edges | 83.9 | 1.1 | 124 | - | <a href="10-circuit-breaker/diagram.png"><img src="10-circuit-breaker/diagram.png" width="220" alt="Circuit breaker"></a> |
| 11 | [Socket.IO cluster with Redis adapter](11-socketio-cluster/) | architecture / flow | small | 9 nodes, 9 edges | 94.1 | 5 | 228 | 47 + 70 vs 228 | <a href="11-socketio-cluster/diagram.png"><img src="11-socketio-cluster/diagram.png" width="220" alt="Socket.IO cluster with Redis adapter"></a> |
| 12 | [Socket.IO connect, upgrade and room broadcast](12-socketio-handshake/) | sequence | medium | 6 participants, 15 messages | 100 | 0.2 | 299 | - | <a href="12-socketio-handshake/diagram.png"><img src="12-socketio-handshake/diagram.png" width="220" alt="Socket.IO connect, upgrade and room broadcast"></a> |
| 13 | [OIDC login (authorization code)](13-oauth-oidc-login/) | sequence | medium | 8 participants, 16 messages | 100 | 0.2 | 320 | 105 + 51 vs 320 | <a href="13-oauth-oidc-login/diagram.png"><img src="13-oauth-oidc-login/diagram.png" width="220" alt="OIDC login (authorization code)"></a> |
| 14 | [Card payments with webhooks](14-stripe-payments-webhooks/) | architecture / flow | medium | 11 nodes, 11 edges | 86.9 | 6.6 | 256 | 100 + 46 vs 256 | <a href="14-stripe-payments-webhooks/diagram.png"><img src="14-stripe-payments-webhooks/diagram.png" width="220" alt="Card payments with webhooks"></a> |
| 15 | [Idempotent payment request with retry](15-stripe-idempotency/) | sequence | medium | 6 participants, 14 messages | 100 | 0.1 | 262 | - | <a href="15-stripe-idempotency/diagram.png"><img src="15-stripe-idempotency/diagram.png" width="220" alt="Idempotent payment request with retry"></a> |
| 16 | [End-to-end session setup (Signal X3DH)](16-whatsapp-e2e-key-exchange/) | sequence | medium | 6 participants, 14 messages | 100 | 0.2 | 304 | - | <a href="16-whatsapp-e2e-key-exchange/diagram.png"><img src="16-whatsapp-e2e-key-exchange/diagram.png" width="220" alt="End-to-end session setup (Signal X3DH)"></a> |
| 17 | [CI/CD pipeline with canary releases](17-cicd-pipeline/) | architecture / flow | medium | 11 nodes, 11 edges | 97.1 | 2.5 | 240 | 82 + 22 vs 240 | <a href="17-cicd-pipeline/diagram.png"><img src="17-cicd-pipeline/diagram.png" width="220" alt="CI/CD pipeline with canary releases"></a> |
| 18 | [RAG question answering](18-llm-rag-pipeline/) | architecture / flow | medium | 13 nodes, 12 edges | 85.5 | 7.7 | 283 | 103 + 31 vs 283 | <a href="18-llm-rag-pipeline/diagram.png"><img src="18-llm-rag-pipeline/diagram.png" width="220" alt="RAG question answering"></a> |
| 19 | [WebRTC call setup with STUN and TURN](19-webrtc-signaling/) | sequence | medium | 6 participants, 18 messages | 100 | 0.3 | 303 | - | <a href="19-webrtc-signaling/diagram.png"><img src="19-webrtc-signaling/diagram.png" width="220" alt="WebRTC call setup with STUN and TURN"></a> |
| 20 | [Access and refresh tokens with rotation](20-auth-refresh-tokens/) | sequence | medium | 6 participants, 17 messages | 100 | 0.2 | 312 | - | <a href="20-auth-refresh-tokens/diagram.png"><img src="20-auth-refresh-tokens/diagram.png" width="220" alt="Access and refresh tokens with rotation"></a> |
| 21 | [Notification service](21-notification-service/) | architecture / flow | medium | 17 nodes, 20 edges | 84.8 | 4.4 | 362 | 121 + 92 vs 362 | <a href="21-notification-service/diagram.png"><img src="21-notification-service/diagram.png" width="220" alt="Notification service"></a> |
| 22 | [IoT telemetry platform](22-iot-telemetry/) | architecture / flow | medium | 12 nodes, 12 edges | 87.4 | 2.7 | 255 | - | <a href="22-iot-telemetry/diagram.png"><img src="22-iot-telemetry/diagram.png" width="220" alt="IoT telemetry platform"></a> |
| 23 | [ELT data warehouse](23-data-warehouse-elt/) | architecture / flow | medium | 13 nodes, 12 edges | 90.4 | 2.5 | 289 | - | <a href="23-data-warehouse-elt/diagram.png"><img src="23-data-warehouse-elt/diagram.png" width="220" alt="ELT data warehouse"></a> |
| 24 | [Search indexing and query path](24-search-indexing/) | architecture / flow | small | 10 nodes, 9 edges | 88 | 7.8 | 253 | 13 vs 253 | <a href="24-search-indexing/diagram.png"><img src="24-search-indexing/diagram.png" width="220" alt="Search indexing and query path"></a> |
| 25 | [Collaborative editing with a CRDT (Yjs)](25-crdt-collaborative-editor/) | sequence | medium | 5 participants, 15 messages | 100 | 0.1 | 295 | - | <a href="25-crdt-collaborative-editor/diagram.png"><img src="25-crdt-collaborative-editor/diagram.png" width="220" alt="Collaborative editing with a CRDT (Yjs)"></a> |
| 26 | [WhatsApp-style messaging backend](26-whatsapp-backend/) | architecture / flow | large | 25 nodes, 26 edges | 82.4 | 10.6 | 508 | 120 + 161 vs 508 | <a href="26-whatsapp-backend/diagram.png"><img src="26-whatsapp-backend/diagram.png" width="220" alt="WhatsApp-style messaging backend"></a> |
| 27 | [Slack-style real-time messaging](27-slack-realtime-messaging/) | architecture / flow | large | 25 nodes, 26 edges | 78.4 | 9.9 | 507 | - | <a href="27-slack-realtime-messaging/diagram.png"><img src="27-slack-realtime-messaging/diagram.png" width="220" alt="Slack-style real-time messaging"></a> |
| 28 | [Ride matching (Uber-style marketplace)](28-uber-ride-matching/) | architecture / flow | large | 25 nodes, 28 edges | 73.9 | 10.4 | 539 | - | <a href="28-uber-ride-matching/diagram.png"><img src="28-uber-ride-matching/diagram.png" width="220" alt="Ride matching (Uber-style marketplace)"></a> |
| 29 | [Netflix-style video streaming](29-netflix-streaming/) | architecture / flow | large | 25 nodes, 26 edges | 87.6 | 14.5 | 499 | 87 + 49 vs 499 | <a href="29-netflix-streaming/diagram.png"><img src="29-netflix-streaming/diagram.png" width="220" alt="Netflix-style video streaming"></a> |
| 30 | [Home timeline fan-out (Twitter/X-style)](30-twitter-timeline-fanout/) | architecture / flow | large | 25 nodes, 27 edges | 80.9 | 10.2 | 500 | - | <a href="30-twitter-timeline-fanout/diagram.png"><img src="30-twitter-timeline-fanout/diagram.png" width="220" alt="Home timeline fan-out (Twitter/X-style)"></a> |
| 31 | [Kubernetes control plane and nodes](31-kubernetes-cluster/) | architecture / flow | large | 23 nodes, 23 edges | 82.2 | 8.6 | 526 | 162 + 70 vs 526 | <a href="31-kubernetes-cluster/diagram.png"><img src="31-kubernetes-cluster/diagram.png" width="220" alt="Kubernetes control plane and nodes"></a> |
| 32 | [Event-driven e-commerce on Kafka](32-kafka-event-driven-commerce/) | architecture / flow | large | 25 nodes, 28 edges | 82.9 | 7.1 | 501 | 60 + 121 vs 501 | <a href="32-kafka-event-driven-commerce/diagram.png"><img src="32-kafka-event-driven-commerce/diagram.png" width="220" alt="Event-driven e-commerce on Kafka"></a> |
| 33 | [Food delivery platform (DoorDash-style)](33-food-delivery-platform/) | architecture / flow | large | 26 nodes, 27 edges | 81.6 | 8.6 | 465 | - | <a href="33-food-delivery-platform/diagram.png"><img src="33-food-delivery-platform/diagram.png" width="220" alt="Food delivery platform (DoorDash-style)"></a> |
| 34 | [Core banking ledger (double-entry)](34-core-banking-ledger/) | architecture / flow | large | 24 nodes, 23 edges | 84.8 | 6.1 | 446 | - | <a href="34-core-banking-ledger/diagram.png"><img src="34-core-banking-ledger/diagram.png" width="220" alt="Core banking ledger (double-entry)"></a> |
| 35 | [Multiplayer game backend](35-multiplayer-game-backend/) | architecture / flow | medium | 17 nodes, 19 edges | 82.8 | 7.2 | 376 | - | <a href="35-multiplayer-game-backend/diagram.png"><img src="35-multiplayer-game-backend/diagram.png" width="220" alt="Multiplayer game backend"></a> |
| 36 | [E-commerce marketplace platform](36-ecommerce-marketplace-platform/) | architecture / flow | very large | 61 nodes, 66 edges | 78.2 | 27.8 | 1135 | - | <a href="36-ecommerce-marketplace-platform/diagram.png"><img src="36-ecommerce-marketplace-platform/diagram.png" width="220" alt="E-commerce marketplace platform"></a> |
| 37 | [Ride lifecycle, request to receipt (Uber-style)](37-ride-lifecycle-sequence/) | sequence | very large | 10 participants, 44 messages | 100 | 0.3 | 558 | - | <a href="37-ride-lifecycle-sequence/diagram.png"><img src="37-ride-lifecycle-sequence/diagram.png" width="220" alt="Ride lifecycle, request to receipt (Uber-style)"></a> |
| 38 | [WhatsApp-style message delivery with receipts](38-whatsapp-message-delivery/) | sequence | very large | 9 participants, 30 messages | 100 | 0.2 | 431 | - | <a href="38-whatsapp-message-delivery/diagram.png"><img src="38-whatsapp-message-delivery/diagram.png" width="220" alt="WhatsApp-style message delivery with receipts"></a> |
| 39 | [Kubernetes rollout, kubectl apply to Ready pod](39-kubernetes-rollout-sequence/) | sequence | very large | 12 participants, 29 messages | 100 | 0.2 | 502 | - | <a href="39-kubernetes-rollout-sequence/diagram.png"><img src="39-kubernetes-rollout-sequence/diagram.png" width="220" alt="Kubernetes rollout, kubectl apply to Ready pod"></a> |
| 40 | [Multi-region SaaS platform (cell per region)](40-multi-region-saas/) | architecture / flow | very large | 61 nodes, 69 edges | 69.9 | 22.3 | 1291 | - | <a href="40-multi-region-saas/diagram.png"><img src="40-multi-region-saas/diagram.png" width="220" alt="Multi-region SaaS platform (cell per region)"></a> |

## Evolved diagrams

- **URL shortener** (71 tokens to create): add redirect path with cache (62 vs 120); add id ranges and click analytics (68 vs 177); highlight hot path (27 vs 193)
- **Ride lifecycle** (107 tokens to create): add cancellation and timeouts (110 vs 205); rematch and highlight happy path (32 vs 219)
- **Socket.IO cluster with Redis adapter** (124 tokens to create): sticky sessions and third node (47 vs 158); emit from rest api (70 vs 228)
- **OIDC login (authorization code)** (246 tokens to create): add pkce and nonce (105 vs 288); silent refresh and highlight (51 vs 320)
- **Card payments with webhooks** (141 tokens to create): fulfil from webhooks not redirects (100 vs 225); idempotency (46 vs 256)
- **CI/CD pipeline with canary releases** (154 tokens to create): staging and canary (82 vs 220); automatic rollback (22 vs 240)
- **RAG question answering** (199 tokens to create): rerank and cite (103 vs 264); highlight retrieval (31 vs 283)
- **Notification service** (140 tokens to create): push and sms channels (121 vs 254); preferences tracking dlq (92 vs 362)
- **Search indexing and query path** (233 tokens to create): focus on query path (13 vs 253)
- **WhatsApp-style messaging backend** (254 tokens to create): add media and calls (120 vs 365); accounts groups keys and spam (161 vs 508)
- **Netflix-style video streaming** (365 tokens to create): add personalization (87 vs 460); billing and subtitles (49 vs 499)
- **Kubernetes control plane and nodes** (303 tokens to create): add second worker node (162 vs 466); admission webhooks and cloud controller (70 vs 526)
- **Event-driven e-commerce on Kafka** (318 tokens to create): shipping saga step (60 vs 386); fraud analytics and dlq (121 vs 501)
