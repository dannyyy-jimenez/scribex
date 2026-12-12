# Agent context cost: dgm vs Mermaid vs Excalidraw

Tokens an agent spends to **read** a diagram and to **write an edit**. Every format carries the same
information: labels, descriptions, groups, edge labels and semantic role colours (Mermaid via `classDef` /
`class` / `style` / `linkStyle`). Excalidraw is the native file dgm exports (minified JSON), which is what an
agent would read or write through an Excalidraw MCP server. Tokenizer: o200k_base as a stand-in for Claude's
(ratios matter more than absolute counts). Regenerate with `pnpm tsx packages/bench/src/tokens.ts`.

## Read

| case | nodes | dgm source | dgm outline | Mermaid | Excalidraw | Mermaid / dgm | Excalidraw / dgm |
|---|---:|---:|---:|---:|---:|---:|---:|
| checkout-annotated | 11 | 188 | 203 | 474 | 8765 | 2.5× | 47× |
| checkout | 11 | 174 | 186 | 330 | 9897 | 1.9× | 57× |
| dgm-mcp | 8 | 191 | 172 | 377 | 7935 | 2.0× | 42× |
| login-sequence | 6 | 218 | 103 | 229 | 13587 | 1.1× | 62× |
| order-states | 7 | 125 | 100 | 232 | 6786 | 1.9× | 54× |
| platform | 10 | 200 | 190 | 426 | 9369 | 2.1× | 47× |
| signup | 9 | 145 | 127 | 279 | 7961 | 1.9× | 55× |
| random-20 | 20 | 260 | 298 | 417 | 13275 | 1.6× | 51× |
| random-50 | 50 | 760 | 726 | 1067 | 39373 | 1.4× | 52× |
| random-100 | 100 | 1560 | 1452 | 2123 | 78021 | 1.4× | 50× |
| random-250 | 250 | 3916 | 3610 | 5336 | 197496 | 1.4× | 50× |
| **total** | | **7737** | **7167** | **11290** | **392465** | **1.5×** | **51×** |

## Edit (tokens the agent must output)

- **dgm patch:** `diffText` output, `@base` guard included; applied server-side, layout stays stable.
- **Mermaid lines:** lower bound for a line-level edit (added plus removed lines, no context or anchors); **Mermaid full** is a rewrite.
- **Excalidraw changed:** every element that differs after re-layout (moved nodes, rerouted arrows), plus removed ids. **Excalidraw full** is a rewrite.

| case | edit | dgm patch | Mermaid lines | Mermaid full | Excalidraw changed | Excalidraw full |
|---|---|---:|---:|---:|---:|---:|
| checkout-annotated | add node + edge | 29 | 78 | 494 | 9675 | 9900 |
| checkout-annotated | relabel | 21 | 23 | 473 | 7820 | 8752 |
| checkout-annotated | restyle (role) | 16 | 36 | 494 | 149 | 8762 |
| checkout-annotated | delete node | 14 | 188 | 430 | 6876 | 7050 |
| checkout-annotated | rewire edge | 21 | 10 | 474 | 8530 | 8749 |
| checkout | add node + edge | 29 | 38 | 350 | 6541 | 11046 |
| checkout | relabel | 21 | 23 | 329 | 7269 | 9903 |
| checkout | restyle (role) | 16 | 37 | 349 | 150 | 9896 |
| checkout | delete node | 14 | 53 | 297 | 7033 | 8261 |
| checkout | rewire edge | 21 | 10 | 330 | 8865 | 9925 |
| dgm-mcp | add node + edge | 29 | 30 | 397 | 1225 | 9010 |
| dgm-mcp | relabel | 21 | 21 | 378 | 363 | 7937 |
| dgm-mcp | restyle (role) | 16 | 33 | 396 | 148 | 7930 |
| dgm-mcp | delete node | 14 | 37 | 354 | 6727 | 6933 |
| dgm-mcp | rewire edge | 21 | 10 | 377 | 7761 | 7988 |
| login-sequence | add node + edge | 29 | 19 | 248 | 2273 | 14801 |
| login-sequence | relabel | 21 | 19 | 234 | 12719 | 13759 |
| login-sequence | restyle (role) | 17 | 0 | 229 | 313 | 13577 |
| login-sequence | delete node | 14 | 127 | 126 | 6395 | 6855 |
| login-sequence | rewire edge | 23 | 18 | 227 | 7440 | 13121 |
| order-states | add node + edge | 29 | 40 | 272 | 6970 | 7902 |
| order-states | relabel | 21 | 21 | 233 | 5099 | 6788 |
| order-states | restyle (role) | 16 | 32 | 232 | 170 | 6783 |
| order-states | delete node | 14 | 57 | 191 | 4294 | 4426 |
| order-states | rewire edge | 21 | 15 | 227 | 6246 | 6444 |
| platform | add node + edge | 29 | 38 | 446 | 10269 | 10494 |
| platform | relabel | 21 | 24 | 424 | 9130 | 9355 |
| platform | restyle (role) | 17 | 38 | 446 | 9133 | 9358 |
| platform | delete node | 14 | 46 | 396 | 7858 | 8050 |
| platform | rewire edge | 22 | 11 | 427 | 9202 | 9422 |
| signup | add node + edge | 29 | 40 | 319 | 8858 | 9083 |
| signup | relabel | 21 | 19 | 282 | 7987 | 8207 |
| signup | restyle (role) | 16 | 28 | 279 | 7779 | 8004 |
| signup | delete node | 14 | 56 | 241 | 5682 | 5826 |
| signup | rewire edge | 21 | 13 | 276 | 7514 | 7715 |
| random-20 | add node + edge | 29 | 37 | 438 | 5977 | 14434 |
| random-20 | relabel | 21 | 20 | 421 | 9374 | 13454 |
| random-20 | restyle (role) | 16 | 100 | 437 | 167 | 13270 |
| random-20 | delete node | 14 | 93 | 400 | 6760 | 12666 |
| random-20 | rewire edge | 24 | 14 | 417 | 11243 | 13287 |
| random-50 | add node + edge | 31 | 49 | 1088 | 39560 | 40275 |
| random-50 | relabel | 23 | 21 | 1070 | 38796 | 39506 |
| random-50 | restyle (role) | 18 | 208 | 1087 | 38607 | 39322 |
| random-50 | delete node | 16 | 207 | 1044 | 36762 | 38029 |
| random-50 | rewire edge | 26 | 14 | 1067 | 37701 | 38997 |
| random-100 | add node + edge | 30 | 77 | 2144 | 77318 | 77377 |
| random-100 | relabel | 22 | 20 | 2127 | 77399 | 77453 |
| random-100 | restyle (role) | 17 | 380 | 2143 | 76184 | 76243 |
| random-100 | delete node | 15 | 394 | 2085 | 75729 | 75751 |
| random-100 | rewire edge | 25 | 14 | 2123 | 77113 | 77165 |
| random-250 | add node + edge | 32 | 105 | 5357 | 201129 | 201188 |
| random-250 | relabel | 24 | 20 | 5340 | 200181 | 200235 |
| random-250 | restyle (role) | 19 | 952 | 5356 | 199988 | 200047 |
| random-250 | delete node | 17 | 945 | 5319 | 199405 | 199448 |
| random-250 | rewire edge | 27 | 14 | 5336 | 200069 | 200121 |
| **total** | | **1158** | **4972** | **56476** | **1823925** | **1960280** |

**Summary:**
- **Reading:** Mermaid costs 1.5× and Excalidraw 51× the tokens of dgm source. dgm's outline view costs 0.93× the source.
- **Editing:** a dgm patch is 4.3× smaller than the best case for a line edit to Mermaid, 49× smaller than a Mermaid rewrite, and 1575× smaller than the changed Excalidraw elements.
