# Changelog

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
