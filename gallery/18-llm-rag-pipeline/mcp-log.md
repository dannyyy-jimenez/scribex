# 18-llm-rag-pipeline: MCP session

Every tool call made to build this diagram, with the server responses (links elided).

## diagram_check

```
quality 91.3/100 · 9 nodes · 9 edges · 0 crossings · 1323×408px
issues: aspect 4.63: very wide; try direction: down
```

## diagram_create (199 tokens of source)

```
id: wXrHSNJpqFwXYGeEYCSENQ
version: 16b5jqk9lwp
expires: 2026-12-12T00:39:31.000Z
view (anyone with this link): <link>
scene (for @scribex/web): <link>
excalidraw: <link>
quality 91.3/100 · 9 nodes · 9 edges · 0 crossings · 1323×408px
issues: aspect 4.63: very wide; try direction: down
```

## diagram_patch: rerank and cite (103 tokens of patch vs 264 tokens for the full source)

```
group query {
  + qembed: Query embedding [compute]
  + rerank: Reranker | cross-encoder, top 8 [compute]
  + prompt: Prompt builder | context + citations [compute]
}
~ retriever: Retriever | top-k 40, filters
- api -> retriever
- retriever -> llm
+ api -> qembed -> retriever
+ retriever -> rerank -> prompt -> llm
~ llm -> api: answer + sources
```

```
version: 20m2xh7cloh
applied:
~ retriever: Retriever | top-k 40, filters
+ qembed: Query embedding [compute, group=query]
+ rerank: Reranker | cross-encoder, top 8 [compute, group=query]
+ prompt: Prompt builder | context + citations [compute, group=query]
- api -> retriever
- retriever -> llm
~ llm -> api: answer + sources
+ api -> qembed
+ qembed -> retriever
+ retriever -> rerank
+ rerank -> prompt
+ prompt -> llm
quality 85.1/100 · 12 nodes · 12 edges · 1 crossings · 1750×408px
issues: aspect 5.88: very wide; try direction: down
```

## diagram_patch: highlight retrieval (31 tokens of patch vs 283 tokens for the full source)

```
~ retriever -> vdb [highlight]
~ rerank [highlight]
+ note on vdb: ANN gives recall; the reranker gives precision
```

```
version: 1hjny630fe5
applied:
~ rerank [highlight]
+ note1: ANN gives recall; the reranker gives precision [note, pin=vdb]
~ retriever -> vdb [highlight]
quality 85.5/100 · 13 nodes · 12 edges · 1 crossings · 1750×408px
issues: aspect 5.88: very wide; try direction: down
```

## diagram_history

```
[
 {
  "key": "0mxjmocg10000mcp",
  "version": "1hjny630fe5",
  "ops": 5,
  "msg": "highlight retrieval"
 },
 {
  "key": "0mxjmocfb0000mcp",
  "version": "20m2xh7cloh",
  "ops": 22,
  "msg": "rerank and cite"
 },
 {
  "key": "0mxjmocev0000mcp",
  "version": "16b5jqk9lwp",
  "ops": 38,
  "msg": "create"
 }
]
```
