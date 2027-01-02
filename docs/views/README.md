# Metric views

Run `pnpm dgm render docs/views/heatmap.dgm -o heatmap.png` or change the filename to another example. All fourteen use the existing parser, layout, SVG and web renderer. The PNGs below are CLI output. Excalidraw and Mermaid exports do not preserve the chart encodings.

Node and group labels written as `Title | description` follow the flowchart rule everywhere: group headers show the description beside the title in lighter type, and chart marks (sankey, force, bubbles, density, voronoi, and the hierarchy views) show the title only. Hierarchy tooltips keep the description.

## Line, step and bar charts, and stat cards

[Line source](line.dgm) · [Step source](step.dgm) · [Bar source](bar.dgm) · [Stat source](stat.dgm)

| Line | Step |
|---|---|
| ![Line](line.png) | ![Step](step.png) |
| **Bar** | **Stat cards** |
| ![Bar](bar.png) | ![Stat cards](stat.png) |

Start with `type: chart`. After it, `x:` lists the categories in order and `y:` gives the value axis's unit and, if you want to fix it, its range (`y: % 0..100`). Outside a chart, `x` and `y` are ordinary node ids. One chart draws one kind of thing:

- **Series**: `api: API [values=182 176 190]`, one value per category. Add `[step]` for a value that holds until it changes (replicas, plan tiers). Each line is labelled at its end with its last value and name, so there is no legend. Colours follow declaration order, never rank, and a chart takes at most eight series.
- **Bars**: `checkout: Checkout [value=82]`, one row per node in declaration order. `[highlight]` keeps a bar coloured and greys the rest. Negative values draw leftward from zero.
- **Stat cards**: `p95: p95 latency | a note under the card [stat, value=212, unit=ms, was=194, better=down]`. `was` adds the change, written as a word (`better`, `worse`) beside an arrow, not by colour alone. `values=` adds a sparkline and `of=100` a meter.

Series and bars take `[rule, value=7]` for a threshold (`error` draws it red). Series take `[note, at=Thu]` to pin a note to a category. Without a range, the value axis starts at zero unless the values sit far from it, and its ticks fall on 1, 2, 2.5 or 5 times a power of ten. Every point and bar has a tooltip.

Render a new version against an old one with `--compare`: changed bars keep their colour with the old value marked, unchanged bars go grey, a new bar says `new`, and a changed series draws its old line dashed behind it.

```text
type: chart
title: Error budget left
y: % 0..100

checkout: Checkout [value=82]
payments: Payments [value=31, highlight]
```

## Native hierarchy views

[Pack source](pack.dgm) · [Treemap source](treemap.dgm) · [Sunburst source](sunburst.dgm) · [D3 comparison](bench.md)

| Circle packing | Binary treemap | Sunburst |
|---|---|---|
| ![Pack](pack.png) | ![Treemap](treemap.png) | ![Sunburst](sunburst.png) |

Use the same weighted leaves and nested groups. Change the type to switch layouts. Leaf circle area, rectangle area within each content region, and angular span represent value respectively. Treemap headers reserve space. Supply positive finite values, with units in the title. Tiny marks retain SVG titles. A name that does not fit is wrapped onto two lines or shortened with an ellipsis (the full name stays in the tooltip). On a sunburst, a name that does not fit across the arc is drawn along the radius when the ring is deep enough, and truncated only when neither direction fits. An extra nested level scales that branch's rings so every leaf ends on the same outer circle. Marks too small for even that are listed below the chart, largest first (up to eight, then a count). Use smaller groups for printing. Run `pnpm bench:hierarchy` to reproduce the timing and label coverage experiment.

```text
type: pack
title: Monthly cost (USD)
group cloud: Cloud [compute] {
  api: API [value=450]
  db: Database [value=1200]
  cache: Redis [value=320]
}
```

## Networks and spatial views

| [Force source](force.dgm) | [Sankey source](sankey.dgm) |
|---|---|
| ![Force](force.png) | ![Sankey](sankey.png) |
| [Density source](density.dgm) | [Voronoi source](voronoi.dgm) |
| ![Density](density.png) | ![Voronoi](voronoi.png) |

These four use flat input. Force layouts are for neighborhoods up to 400 nodes without self loops. Past about 10 connected nodes the simulation runs longer, caps node size so a long label cannot inflate the circle, and separates boxes in both directions. Lint suggests a heatgraph or a flowchart once a connected force graph grows past that. Links can still cross. Sankey ribbons take positive `value` on directed links in a DAG. Bars show the larger of inflow and outflow. Edge titles give exact amounts. Links spanning several ranks can pass behind bars. The graph scorer checks connector center chords and cannot validate curved ribbons.

Density and Voronoi use `x` and `y` observations between 0 and 100 with the origin at the lower left. Distances are in the rendered 720 × 480 plane. Density adds Gaussian kernels with optional positive weights on a 120 × 80 grid, then scales to the peak. Voronoi assigns each region to its closest site. Coincident sites are invalid.

## Heatmap

[Source](heatmap.dgm) · [Full-size PNG](heatmap.png)

![Quality scores for the eleven layout benchmarks](heatmap.png)

Each node is one measurement. Its label identifies the row and its `column` identifies the column. First appearance sets the order. Omit a cell to leave it blank. The blank in this snapshot of [the benchmark](../bench.md) is the skipped tuned ELK run. Only dgm retained groups for platform and dgm-mcp.

```text
type: heatmap
a: Checkout [column=dgm, value=95.8]
b: Checkout [column=elk, value=91.5]
```

Both heat views map the smallest observed value to light blue and the largest to dark blue. Equal values use the midpoint. Compare colors within a single diagram. Values must be finite.

## Heat graph

[Source](heatgraph.dgm) · [Full-size PNG](heatgraph.png)

![Checkout flow with incoming and outgoing connection counts](heatgraph.png)

Add `type: heatgraph` to a flowchart to shade nodes by how many connections they have. `color: total` (the default) counts incoming plus outgoing edges, and a self-loop counts twice. `color: in` counts incoming edges only, and `color: out` counts outgoing edges only. To show your own metric, set `[value=42]` on one or more nodes; that replaces the connection count. Unmeasured nodes keep their ordinary styling. Include units in the title.

## Clustered bubbles

[Source](bubbles.dgm) · [Full-size PNG](bubbles.png)

![Illustrative monthly costs grouped by compute and storage](bubbles.png)

Use `type: bubbles` with a nonnegative `value` per node. Circle area is proportional to value across all groups. Zero keeps its label with no circle. Flat groups use a deterministic grid in declaration order. Bubble and matrix views do not accept edges.

## Measuring performance

Run `pnpm bench:views` for median parse-to-SVG time and SVG bytes on these examples. The command also times quality checks separately on the 250, 500 and 1,000 node synthetic graphs. Each median uses 25 samples after a warm-up. Row and column headers are drawn, but the quality report counts only the cells. The graph quality score is meaningful only for connected layouts.
