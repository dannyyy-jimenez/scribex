# Scribex design system

Scribex's default output follows one visual language: minimalist, flat technical architecture
illustrations in the spirit of Stripe, Linear, Vercel and Cloudflare engineering docs. Every
diagram should be ready for a design review or exec deck without manual cleanup.

The renderer (`@scribex/render-svg`, `@scribex/web`, CLI PNG) enforces most of this by default. Authors
(people and agents) are responsible for the parts it can't infer: **roles**, **concise labels** and
**sensible grouping**.

## Tokens

### Semantic roles (colour = responsibility, never decoration)

| role | use for | light fill | light border | DSL words |
|---|---|---|---|---|
| `external` | users, clients, third parties, anything outside your system (default) | `#F4F4F5` | `#A1A1AA` | `external` `neutral` `client` `thirdparty` |
| `infra` | infrastructure, orchestration, platforms, edges | `#FFF4E8` | `#E88A32` | `infra` `infrastructure` `orchestration` `platform` |
| `compute` | services, agents, workers, execution | `#E8F3E9` | `#31965C` | `compute` `agent` `execution` `worker` `runtime` |
| `storage` | databases, caches, queues as dependencies | `#EEF0F6` | `#78839B` | `storage` `data` `dependency` `persistence` |
| `api` | APIs, gateways, communication layers | `#EAF2FC` | `#5285C4` | `api` `communication` `network` `interface` |
| `error` | failure paths, error handling | `#FCEBEC` | `#CB6262` | `error` `failure` `fault` |

Dark-mode equivalents live in `THEMES.dark` (`packages/render-svg/src/index.ts`). Cylinders default to
`storage` and everything else to `external`. Roles apply to nodes, edges and groups. An `error` edge is
drawn dashed in the error colour.

There are no custom colours. A colour in the source (`[fill=#f00]`, `stroke=`, `color=`, or Mermaid `style`, `classDef`
and `class` lines) becomes the role whose colour is nearest, with a lint warning: reds and pinks are `error`, oranges
and yellows `infra`, greens `compute`, blues and purples `api`, slate blues `storage`, and greys `external`. An explicit
role always wins. So a red box always means failure, in every diagram.

### Typography

- Family: Geist (Vercel, SIL Open Font License), then Helvetica / Arial / Liberation Sans. Text is measured with Geist's
  own advance widths, so layout is deterministic. The fallbacks are 2-6% narrower, so a viewer without Geist (an SVG
  in an `<img>`, a page that doesn't load it) still fits every label, with a little more room. PNG output bundles Geist,
  plus DejaVu Sans (Arabic and emoji) and Droid Sans Fallback (CJK), so those scripts draw the same on every machine.
  scribex.dev and self-hosted viewers serve `geist.woff2`: the variable font (weights 100-900) subset to Latin,
  punctuation and arrows (34 KB).
- Component title: 14px, weight 600.
- Description: 12px, regular, muted (`#52525B`).
- Edge labels: 11px on a background knockout.
- Group labels: 12px, weight 600, in the role's colour.
- Diagram title: 16px, weight 600, top left.

### Geometry and strokes

- Node strokes are 1.25px. Edges are 1.25px. Group boundaries are 1px dashed (5/4).
- Corner radius is 8px for boxes, 14px for `round`, and full for `pill`.
- Arrowheads are small and filled (8 × 7px).
- Group fills are the role tint at 45% opacity.
- There are no shadows, gradients, hachure or icons.

### Spacing

- Sizes snap to a grid: widths to 16px and heights to 8px.
- Box nodes in the same rank share the same width or height.
- Node separation is 48px; rank separation is 64px plus the routing tracks.
- Groups have 20px padding and a 24px header.
- Connectors run in the free middle of a channel, never inside a group's padding.

## Authoring rules

```
title: Checkout service
direction: down                       # down for hierarchies, right for pipelines

web: Web App | Next.js storefront [external]
api: API Gateway | auth, rate limits [api]
group svc: Services [compute] {
  orders: Order Service | pricing, holds [compute]
}
db: Postgres | orders, products [storage]

web -> api: HTTPS
api -> orders
orders -> db
orders -> dlq: on failure [error]
```

- `Title | description` separates the component name (semibold) from implementation detail (muted).
  Keep both short: a title is 1–3 words; a description is a few words.
- Give every node a role. Uncoloured diagrams read as generic flowcharts.
- Use groups (dashed containers) for trust boundaries, execution environments and domains. Nest
  them as needed.
- Pick the reading direction deliberately: `down` for layered architectures, `right` for pipelines.
- When a diagram passes about 15–20 nodes or needs many long cross-links, split it into focused
  diagrams.

## Annotations and emphasis

| element | look | DSL |
|---|---|---|
| sticky note | pale card `#FFF9E6` (dark `#1E1B10`) with a 3px `#D4B24C` / `#B8993F` accent bar, 12.5px regular left-aligned text in body ink, hairline connector 16px from its target | `note on api: text` · `note on a, b: text` |
| highlight | node: 2.5px stroke and a soft halo; edge: 2.5px in the text colour; group: solid 1.75px border | `api [highlight]` · `a -> b [highlight]` · `group g: G [compute, highlight] {` |
| focus | everything outside the named items drawn at 28% opacity | `focus: api, db` |
| sequence frame | thin neutral box (`#A1A1AA`), tab with the kind, `[condition]` beside it; `else`/`and` as a dashed divider | `loop id: cond { … }` · `alt ok: valid { … } else bad: invalid { … }` |
| activation bar | 10px bar in the participant's role colours, nested bars offset 4px | automatic: a call answered by a `-.->` reply |

- Notes explain; they are not components, so they are drawn quieter than any component: smaller regular
  text, no border, no folded corner. Placing the explanation right beside what it explains follows the
  split-attention and spatial-contiguity findings (Chandler & Sweller 1991; Ginns 2006); keeping it visually
  secondary leaves the first look for the architecture and any highlight.
- Notes explain; they are not components. Keep them to one short sentence. Use at most a few per
  diagram, and never use notes to carry structure that belongs in nodes or edges.
- Notes are placed automatically beside their target, in free space: they never cover nodes, labels or
  foreign groups.
- Highlight one path or area that the reader should look at first. If everything is highlighted,
  nothing is: highlight no more than a handful of items.
- Use `focus:` to present one part of a large diagram without editing it. Use a separate diagram when
  the focused part should stand alone.
- In sequence diagrams, `note over a, b` spans the participants; `note left of` and `note right of`
  sit beside one lifeline. Notes follow the message before them.

## Code diagrams

A sequence diagram becomes a code diagram when its messages carry bindings (`ref`, `signature`, `types`, `tests`,
`file`, `change`, `method`, `vars`). The sequence stays the main view; a *Files, methods and tests* panel sits to
its right with the touched files (new, edited, existing) and one row per bound message, keyed by the same ref
that prefixes the arrow label. Consumers (`consumers:`) are drawn first and marked *Consumer*; `goal:` is a
bold line under the title.

- One ref per message. Refs without a value are numbered M1, M2, … in source order.
- Keep signatures exact and tests one line each; the panel is for review, not prose.
- Mark the change honestly: `new` files are created, `edited` ones change, `existing` ones are only called.

## Intents

Split work for parallel agents in two levels. The spec is the high-level design: the intent's one diagram without
`task:`, a sequence whose messages to build carry `[step=S1]` (unmarked messages are existing context). Each task is a
low-level code diagram with `intent:`, `task:` and `covers:`. A task diagram is one agent's assignment, so make it the
smallest piece with a check of its own.

- Every spec step belongs to exactly one task; a task covers at least one step.

- Widen the first wave: a task needs another only when it uses what that task delivers. Never drop a real need to
  gain parallelism; the planner catches a code diagram that calls a file another task changes.
- Give each file one owner. When two tasks must change the same file, move that change into its own task they both
  need, or order them.
- Name a check a person or a CI job can run, not a description of one.
- The plan diagram (`diagram_plan`, `scribex plan -o`) draws one dashed group per wave and highlights the tasks that
  are ready; done tasks use the compute colour.

## QA loop (required before delivering a diagram)

1. Run `pnpm scribex lint file.dgm`. It needs 0 overlaps and no diagnostics, and it reports crossings,
   bends and size.
2. Run `pnpm scribex render file.dgm -o out/file.png`, then **look at the PNG**.
3. Check for:
   - misaligned rows (staircases)
   - connectors hugging or running along group borders
   - long detours
   - clipped or crowded labels
   - excess whitespace or extreme aspect ratios
   - missing roles
4. Fix the source (roles, grouping, direction, label length) or the engine, then render again.

Valid source does not guarantee an acceptable picture. Always inspect the render.

## Excalidraw (when exporting or using its tools)

- Set roughness to 0 and use solid fills.
- Use a clean sans-serif font and thin, consistent strokes.
- Draw components as rounded rectangles and logical boundaries as dashed rectangles.
- Use elbow arrows and apply the palette above.
- Keep native, editable elements.

## Review before delivery

Render a PNG or SVG and inspect it at the size a reviewer will see. Walk the main route, an exception and the return path. Check the smallest label, the longest method signature, each branch header and the outside edge of every container. Correct overlap, clipping, ambiguous direction and missing clearance in the source or renderer, then render and inspect again. A layout score cannot certify this step.

Use the six light pairs above by default. Label roles explicitly when a border carries insufficient contrast. For large systems, provide a focused overview and linked detail diagrams.
