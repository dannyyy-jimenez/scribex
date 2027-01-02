# Changelog

## 0.2.14

`type: chart` draws line, step and bar charts and stat cards, in the same text format as the diagrams, so an agent patches one value instead of redrawing a chart. `x: Mon, Tue, Wed` names the categories and `y: ms 0..300` the value axis's unit and, optionally, its range; both are settings only after `type: chart`, and stay node ids elsewhere. A series is `api: API [values=182 176 190]`, with `[step]` for a value that holds until it changes. A node with one `[value=82]` is a bar, `[highlight]` keeps one bar coloured while the rest go grey, `[rule, value=7, error]` draws a threshold, and `[note, at=Thu]` pins a note to a category. `[stat, value=212, unit=ms, was=194, better=down]` is a stat card; the change is written as `+18 ms from 194 ms · worse` beside an arrow, so it never relies on colour alone, and `values=` adds a sparkline and `of=100` a meter. Each series is labelled at its line end with its last value, in a fixed order of eight colours checked for colour-blind separation in both themes; a ninth series is an error with a hint to split the chart. Against a compared version (`--compare`, `layout(doc, { compare })`, `diagram_share` with `compare=1`), a bar that changed keeps its colour and shows its old value as a dashed mark with `+12% from 70%`, unchanged bars go grey, a new bar says `new`, and a changed series draws its old line dashed behind it. Lint and layout report the same mistakes on their lines: bars and series mixed, cards mixed with a plot, more values than categories, a note at an unknown category, edges or groups in a chart. Every hover target has a title (`API · Thu · 248 ms`). Examples are in [docs/views](docs/views/README.md).

The SVG renderer draws chart marks in every bundle, and lint checks charts without their layout code: the flowchart engine is 50.3 KB gzip (was 47.6 KB) and every kind 67.0 KB (was 61.1 KB). The README's other size figures are re-measured too.

`scribex-web` is 0.1.13 and `scribex-react` is 0.1.12; their bundles draw the new type. The MCP `serverInfo.version` reports 0.2.14.

## 0.2.13

Edges draw themselves in. `renderSvg(scene, { animate: true })` draws the highlighted edges one after another in route order, with their arrowheads and labels following and the rest of the diagram dimming, as on the scribex.dev landing page (which now uses it); with nothing highlighted it draws every edge, sweeping from where the flow starts. `animate` also takes a list of edge ids. In `scribex-web` (`mount`, `<scribex-diagram>`) and `scribex-react`, the edges an update adds, and edges that become highlighted, draw themselves in, so `<ScribexReplay>`, the scribex.dev player and live diagrams show each step's new connections being drawn. Dashed edges fade in instead, the whole set takes at most about 1.5 s, and nothing moves for readers who prefer reduced motion or in still images.

`diagram_query` answers several questions in one call: pass `queries`, a list of up to 20 `{op, nodes, from, to, avoid, depth}`, and the answers come back under numbered headings, with an error for a bad question in its place rather than failing the batch. The CLI does the same with `scribex query file.dgm -` and one question per line on stdin; patch lines (`+`, `~`, `-`) between those questions change the diagram in memory for the questions after them, so "what breaks after these changes" needs no separate patch and no write. The structure benchmark was rerun three more times with the tool sessions answering everything in one such call: Scribex tools were the fastest input at every size (17.8 s against 19.3 s for Mermaid at 12 services, 20 s against 42 s at 60, 31 s against 132 s at 300) and the only one exact on every question. The structure benchmark's tool sessions run the built CLI, as `npx scribex` does, instead of the TypeScript source, which spent about 0.45 s starting up on every call, and are told to batch their questions. The benchmark's generated diagrams name groups `<domain>_domain`, since a group may no longer share a node's id.

`scribex-web` is 0.1.12 and `scribex-react` is 0.1.11. The MCP `serverInfo.version` reports 0.2.13.

## 0.2.12

An empty force diagram renders a 64×64 canvas, the same finite SVG as an empty state diagram. A Sankey cycle names the edge that closes it and reports that edge's line (`b -> a closes a cycle a -> b -> a`, and a self-loop `a -> a closes a cycle a -> a`). The site worker redirects public `http` requests to the same path and query on `https` with 308, so a POST body is kept, and sends `Strict-Transport-Security: max-age=31536000` on https responses. `localhost`, `127.0.0.1`, `[::1]` and `*.localhost` stay on http. `wrangler dev` rewrites every request onto the custom domain, so a loopback `cf-connecting-ip` is also left on http.

`scribex-web` is 0.1.11. Its full and lazy bundles include the layout fix. `scribex-react` stays 0.1.10. Its shipped code is unchanged. The MCP `serverInfo.version` is read from `packages/scribex/package.json`, so it reports 0.2.12.

## 0.2.11

`diagram_check` rejects a non-boolean `svg` (`"yes"`, `"true"`, `1`) with `svg must be a boolean`, the same way a non-string `source` is rejected. Omitting `svg`, or passing `true` or `false`, is unchanged. An unknown tool name is a JSON-RPC error with code -32602, including when a prefix is set. A bad argument or a missing diagram is still a tool result with `isError`. Arguments are checked against the types declared on each tool.

`scribex-web` and `scribex-react` stay 0.1.10. Their shipped code is unchanged. The MCP `serverInfo.version` is read from `packages/scribex/package.json`, so it reports 0.2.11.

## 0.2.10

Copy buttons on the landing page name what they copied. The Claude Code command says "Command copied", the JSON config says "Config copied", and diagram source, including every example, says "Source copied". The MCP URL still says "MCP URL copied". A button can set its own message with `data-copied`; otherwise the message follows `data-copy`.

`scribex-web` and `scribex-react` stay 0.1.10. Their shipped code is unchanged. The MCP `serverInfo.version` is read from `packages/scribex/package.json`, so it reports 0.2.10.

## 0.2.9

Swimlanes and the legend strip stay in place when a diagram is laid out again from the previous scene, so a label edit, `scribex render --compare` and replay no longer jump to the shared layout. Port assignment and straightening honour the time budget, so a long chain stops near its deadline instead of running on. A legend titled Legend or Key wraps its chips to the lane width however many keys it has, and a group whose id is `key` or `legend` is an ordinary group unless the title says so. A long lane or group title widens the box when there is room, and is cut with the full text in a tooltip when the next title is in the way. Dense force graphs of up to 16 nodes sit on a circle so straight chords miss the other nodes. Force layout no longer calls `Math.hypot`, `Math.cos` or `Math.sin`, so the CLI and Workers agree. Inlined SVG ids include the theme, and each mounted diagram scopes its transition to itself.

`scribex-web` and `scribex-react` are 0.1.10. The MCP `serverInfo.version` is read from `packages/scribex/package.json`, so it reports 0.2.9.

## 0.2.8

A legend's keys are drawn like the lines of the change caption: a small swatch in the key's colour with + for a key that means new, a dot for modified, − for removed or an error, and a plain swatch otherwise, then the label in caption text. The player on scribex.dev share links, the docs demo and a self-hosted viewer page has the same design.

`scribex-web` and `scribex-react` are 0.1.9. The MCP `serverInfo.version` reports 0.2.8.

## 0.2.7

`<ScribexReplay>` in `scribex-react` replays a diagram the way an agent built it: the diagram, a status line with the current step and what it did, a track with one segment per step that fills while it plays, and a run log of done, current and upcoming steps. It is light or dark to match `theme`, retunable with `--scribex-*` CSS variables, takes `title` and `unstyled`, and steps with the arrow keys and plays with space. A diagram inlined in a page (by `scribex-web`, `<ScribexDiagram>`, or `renderSvg(scene, { scoped: true })`) scopes its styles to its own theme, so a light and a dark diagram on one page no longer restyle each other.

`scribex-web` and `scribex-react` are 0.1.8. The MCP `serverInfo.version` is read from `packages/scribex/package.json`, so it reports 0.2.7.

## 0.2.6

Scenarios that no arrow connects are drawn as swimlanes: they stack one under another (side by side when the flow runs down), start on one line and share one length, so their first steps line up. A group called Legend or Key that no arrow touches is a borderless strip above the lanes, its title in line with its keys, drawn as small chips. Other unconnected groups are packed in rows when that shows the drawing larger on a laptop screen. In flowcharts, an error exit, and a decision branch beside a path that carries on, hangs straight under its step (beside it when the flow runs down) on one short arrow. The diagram title is drawn in regular weight instead of semibold. The MCP primer recommends `direction: right` for step-by-step flows. `diagram_plan` never approves a split whose checks ran out of the time budget: it reports that the intent is too large to check and should be split.

`scribex-web` and `scribex-react` are 0.1.7. Both bundle the new layout, and the renderer draws the legend strip and the lighter title. The MCP `serverInfo.version` is read from `packages/scribex/package.json`, so it reports 0.2.6.

## 0.2.5

Force layout skips the pairwise untangle above about 150 edges and stops when the 12 second budget is spent, so a dense graph no longer runs for a minute. Small force graphs keep a straight edge when a detour does not clear more nodes, and force coordinates are rounded to a tenth of a pixel. Lint, `diagram_check`, `diagram_create` and `diagram_patch` share one layout deadline: a hint that would run past it is skipped instead of failing a change that was already stored. Aspect-ratio patches quote labels the way `print` does, and a patch that only changes a label no longer warns that the id was declared again. Pack, sunburst and treemap labels break on grapheme boundaries, long labels are cut by a search instead of one character at a time, and a pack group's total is rounded the same way as a leaf value. Sequence Mermaid exports alias sequence keywords and escape `;` in a box label. The MCP endpoint rejects an unsupported `MCP-Protocol-Version` and rejects JSON-RPC batches on the protocol versions that removed them. A self-hosted server keeps its own title and website, and still shows the Scribex icon unless one is set.

`scribex-web` and `scribex-react` are 0.1.6. Both bundle the layout that changed in 0.2.3 and 0.2.4, and again here. The MCP `serverInfo.version` is read from `packages/scribex/package.json`, so it reports 0.2.5.

## 0.2.4

Quality reports from `diagram_create`, `diagram_patch`, `diagram_check` and `scribex lint` include a short patch when a hint has a mechanical fix: missing roles (`~ id [role=compute]`, first three, then `# and N more`) and an aspect ratio that another direction or a label split improves. `diagram_create` and `diagram_patch` take `ttl` (seconds, default 1 hour, up to 30 days) and say when the view link expires; `diagram_share` still issues a permanent link or a longer one. The MCP server negotiates protocol versions 2025-11-25, 2025-06-18 and 2025-03-26, and a self-hosted toolkit advertises the Scribex icon unless one is set.

## 0.2.3

Layout stops when a diagram exceeds the 12 second budget, including ordering and coordinates, instead of only around network simplex. Mermaid export aliases reserved ids (`graph`, `end`, and the other words Mermaid treats as syntax) and writes a space for an empty label, so the export parses in Mermaid 11. A sequence note whose target does not exist is left out of that export. A diff that turns a group into a node and gives it edges applies. Quoted ids that would slug to the same id stay distinct, with a warning, and do not become a self-loop. `%%` starts a comment only after whitespace, as `//` does. Plan keys that start with `_` are rejected with a message that says a key must start with a letter or digit. Anchor errors name the patch line, and a patch of a stored node keeps that node's source line. On a narrow screen the plan section shows the whole spec, and the history player's button says Pause while it is playing.

## 0.2.2

`@scribex/web` and `scribex-react` are 0.1.5. `@scribex/web`'s source changed in the unreleased #16 fixes, and the React package bundles that renderer together with layout and SVG, so both published bundles move. The MCP `serverInfo.version` is read from `packages/scribex/package.json`, so it reports 0.2.2.

### Included from #16, which merged without a release

Comments, patch anchors, sequence self-messages, flowchart edge order, density and note limits, plan output, chart diagnostics, the state-machine role hint, CLI flag errors, Mermaid `#` and `;` export, and the code-diagram contract panel. PNG loads the subset Noto fonts for emoji and mathematical alphanumerics.

### Gallery fixes

- Force layout of a 20–25 node graph no longer overlaps. Node size is capped, boxes are separated in both directions, and crossings on the 25-node service graph drop from 20 to 10. Lint suggests a heatgraph or a flowchart once a connected force graph grows past about 10 nodes.
- `color: in`, `color: out` or `color: total` (the default) chooses which connections shade a heatgraph. A self-loop still counts twice in the total.
- Reading hints that ask you to label outgoing paths are limited to flowcharts and state machines.
- A heatmap's quality report counts cells. Row and column titles are not nodes. The on-call example reports 44, not 58.
- A diagram with several branches or a loop is summarised as its main path plus those counts. A single labelled fork is unchanged. The line is omitted when it would not read as a sentence.
- A sunburst with an extra nested level scales that branch so every leaf ends on one circle.
- A sunburst label runs along the radius when the arc is too narrow and the ring is deep enough. It is truncated only when neither direction fits.
- `[soft]` or `[constraint=false]` draws an edge and leaves it out of ranking and crossing reduction.
- Sibling groups on the next rank share one header's worth of vertical padding, instead of stacking a header per group.
