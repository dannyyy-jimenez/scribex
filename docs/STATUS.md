# Status

## Works
- **Intents for parallel agents.** `diagram_plan` / `scribex plan` / `planIntent()`: a spec (`[step=S1]` messages) and
  one code diagram per task under an `intent:` key; rejects cycles, unknown needs, missing checks, files two tasks could
  change at once, reads of a file another task changes without `needs:`, calls to methods the owning task never
  designs, and spec steps covered by no task or two; returns dependency waves, ready tasks and a plan diagram. Tested
  in core, over MCP (in-memory and a running worker, `packages/mcp/test/plan.e2e.mjs`) and in the CLI. Not measured:
  whether agents deliver faster with it.
- **Graph queries.** `diagram_query` / `scribex query`: impact, depends, path (with avoid), between, cycles. Property-tested
  against a brute-force transitive closure.
- **Core.** DSL plus patch parser (also accepts common Mermaid flowchart syntax), canonical printer, diff and patch with an
  `@base` guard, HLC-keyed commit log and deterministic replay. Property-tested: round-trip, `patch(a, diff(a,b)) == b`,
  and replay order-independence.
- **Diagram kinds.**
  - Flowcharts and architecture diagrams (layered layout).
  - State diagrams: `[round]` states plus `[initial]` and `[final]` shapes.
  - Sequence diagrams (`type: sequence`): participant columns, message rows, replies, self calls, participant groups,
    automatic activation bars (each alt/par branch restarts from the state at the frame's entry), notes
    (`over`, `left of`, `right of`) and frames (`loop`, `alt`/`else`, `opt`, `par`/`and`, `critical`, `break`, nestable).
- **Annotations.** Sticky notes on any diagram (`note on a, b: …`), placed in free space by a scored candidate search
  with a dotted connector. `[highlight]` on nodes, edges and groups (`[-highlight]` clears it in a patch). `focus:` fades
  everything outside the named items. All of it rides through diff, patch and replay like any other attribute, and
  parallel edges are addressable in patches as `a -> b#2`.
- **Layered layout.**
  - Network-simplex layering, tier columns for one-way sibling groups, doubled ranks for edge labels, and barycenter
    ordering with per-layer transposition and seeded restarts (deterministic, no timing; see docs/research/layout.md).
  - Crossing-aware track assignment: jogs in each channel are sifted to the slot with the fewest crossings.
  - Block placement (straight chains), with a fallback to a per-layer QP when that scores better.
  - Isotonic port assignment, one-bend L routes and orthogonal channel routing.
  - No node overlaps, edges through nodes or label overlaps on every benchmark case and random property-test graph.
- **Outputs.** SVG renderer, browser renderer and PNG in Scribex style. PNG bundles Geist plus DejaVu Sans and Droid Sans
  Fallback, so Latin, Arabic, emoji and CJK are identical on every machine. The CLI also exports Mermaid (`--mermaid`): flowcharts with role classes, notes and highlight, and
  sequence diagrams with notes and frames; every example parses and renders in Mermaid 12. `@scribex/excalidraw` (used by
  the MCP server and the benchmarks) exports native files with notes, frames, activation bars, highlight and focus.
- **Delivery.** CLI, and an MCP Worker (one Durable Object plus SQLite per diagram), tested under `wrangler dev`.
  - Per-user tokens, owner checks on every tool, and 128-bit ids. Read-only view links are separate 128-bit capabilities
    that can be permanent, expiring (HMAC-signed), rotated or revoked. 24 end-to-end access checks pass.
  - Deployed to production on Workers. Auth is off for benchmarking (`DGM_AUTH=off`): anonymous callers are the shared user `public`, and tool text says so. Turning `DGM_AUTH` back on is a deploy decision (it locks out anonymous callers). The production secret name stays `DGM_TOKENS`; self-hosting uses `SCRIBEX_TOKENS`.
  - On websites: `<scribex-diagram>` (7.6 KB gzip / 6.8 KB brotli; 43.5 / 38.0 KB with inline layout) with live updates, replay of stored per-commit
    scenes, click events, light/dark and screen-reader text. Also a zero-JS SVG link. Verified in Chromium with a sample
    docs page.

## Benchmarks
- **Structure (docs/structure-bench.md).** At 300 services, `diagram_query` agents scored 8/8 with about 4k tokens and
  32 s; agents reading prose, Mermaid or Scribex source scored 8/8, 7/8 and 6/8 with 38–43k tokens and 115–131 s. One
  subagent run; needs repeats and a second model.
- **Layout (docs/bench.md).**
  - Scribex has the best score on all 11 layered cases (sequence diagrams and notes are left out: other engines have no
    equivalent), with 0 defects.
  - Mean score is 75.0, against 71.7 for ELK at about 10× the time and 74.4 for elk-tuned at about 30× the time;
    elk-tuned skips the 1,000-node case.
  - Scribex has fewer crossings than ELK at every size: 6,068 against 7,687 at 1,000 nodes (21% fewer).
  - Large graphs still draw wide: random-250 edge length is 12.5 against 6.6 for elk-tuned.
- **Context cost (docs/tokens.md).**
  - Reading costs 1.5× the tokens in Mermaid and 51× in Excalidraw JSON.
  - a Scribex edit is 4.3× smaller than the smallest possible line edit to Mermaid, and about 1,600× smaller than the changed
    Excalidraw elements.
- **Live agent benchmark (`pnpm agent-bench`).**
  - Claude creates and edits the example diagrams in Scribex, Mermaid (rewrite and search/replace) and Excalidraw.
  - Answers are graded by the real parsers against the expected graph. The grader self-test passes 138/138 reference
    answers and catches all 120 no-op edits.
  - It has not been run yet because it needs API credentials: `pnpm agent-bench` prints the plan and a cost estimate,
    and `--yes` runs it.

## Next
1. Repeat the structure benchmark (several runs, a second model) and run the live agent benchmark.
2. Turn auth back on in production.
3. Shorter edges on large graphs: a balanced (Brandes–Köpf style) or partly rigid block placement.
4. MCP: OAuth for MCP clients that support it, snapshots every N commits, and PNG in Workers via resvg-wasm.
5. Mermaid `sequenceDiagram` and `stateDiagram` import.
6. A browser test for `@scribex/web`, and a blind LLM-judge preference eval.
