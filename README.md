# Scribex

**[scribex.dev](https://scribex.dev)** · **[Docs](https://scribex.dev/docs)** · *scriba* (writer) + *ex*ecute: written intent that agents can run queries and edits against.

**Built for parallel agents.** Draw an intent once as a spec, split it into one low-level code diagram per task, with
no cycles between them and a check for each, and `diagram_plan` hands back the waves: every task in a wave can go to its own agent at the same time. A split
where agents could collide is refused before anyone starts. See [Intents](#intents-work-for-parallel-agents).

**Human in the loop.** A diffing engine for diagrams: agents send small patches against the version they read,
people see exactly what changed with a stable layout, and any version can be replayed or handed to the next agent by
id. Semantic DSL in, deterministic orthogonal layout out, the same engine in Cloudflare Workers, the CLI and the
browser.

```
title: Checkout
web: Web App | Next.js storefront [external]
api: API Gateway | auth, rate limits [api]
group backend: Backend [compute] {
  orders: Order Service | pricing, holds [compute]
  db: Postgres | orders, products [storage]
}
web -> api: HTTPS
api -> orders -> db
orders -> dlq: on failure [error]
```

A `#` followed by a letter or digit is text (`issue #42`, `#tag`). A `#` followed by a space is a comment, as are
`//` and `%%` outside quotes. Sequence patches insert a message in place with `[after=id]` or `[before=id]`; `diff`
emits that hint, and it is not stored.

![checkout](docs/checkout.png)

Output follows a built-in design system (docs/DESIGN.md): semantic role colours (`external`, `infra`,
`compute`, `storage`, `api`, `error`), `Title | description` typography, dashed group boundaries,
thin orthogonal connectors and grid-snapped sizes, in light and dark themes.

## What is measured

Every claim below links to a benchmark you can rerun. Anything without one was removed.

- **Structural questions at scale** ([structure benchmark](docs/structure-bench.md)). On a 300-service system (575 nodes,
  954 edges), agents that called `diagram_query` answered 8/8 questions correctly, using about 4k tokens and 32 s.
  Agents that read the whole system as prose, Mermaid or Scribex source scored 8/8, 7/8 and 6/8, using 38–43k tokens and
  115–131 s. At 12 services every arm tied. One run with subagents; repeats and a second model are still to do.
- **Context cost** ([tokens](docs/tokens.md)). Across 11 cases, reading costs 1.5× the tokens in Mermaid and 51× in
  Excalidraw JSON. Across the edit cases, a Scribex patch totals 4.3× fewer output tokens than the smallest possible Mermaid
  line edits (single edge rewires can be smaller in Mermaid) and about 1,600× fewer than the changed Excalidraw elements.
- **Layout** ([bench](docs/bench.md)). Best score on all 11 layered cases against ELK, tuned ELK and dagre, with 0
  defects, at about a tenth of ELK's time. Large graphs still draw wider than tuned ELK.
- **Size** (`pnpm size`). Every diagram kind (parse + layout + SVG) is 67.0 KB gzip; elkjs alone is 441 KB gzip.

## Install

```sh
bun add scribex              # engine + the `scribex` CLI (bunx --bun scribex render x.dgm -o x.svg)
bun add scribex-web          # <scribex-diagram> for any page
bun add scribex-react        # React and Next.js
# npm, pnpm and yarn work too: npm install scribex, npx scribex …
```

Releases are published by [`release.yml`](.github/workflows/release.yml) with npm provenance and approved by a
maintainer with two-factor authentication (staged publishing). `pnpm build:npm` builds all three into `dist-npm/`.

## Packages

The workspace packages below are bundled into the three npm packages above.

| package | what | size (min+gz) |
|---|---|---:|
| `@scribex/core` | parser (DSL + common Mermaid flowchart syntax), ops, diff/patch, HLC op log, replay, outline and graph queries | 16.2 KB (22.7 KB with queries) |
| `@scribex/layout` | layered + sequence layout with font metrics, orthogonal routing, groups, stable re-layout, quality metrics | (in full engine) |
| `@scribex/render-svg` | scene → SVG string (no DOM; Workers-safe) | 9.1 KB |
| `@scribex/web` | browser renderer: mounts a pre-laid-out scene, keyed minimal updates, animated transitions | 9.0 KB |
| `@scribex/react` | React and Next.js: `<ScribexDiagram>` (server-renders a given scene), `useScribexHistory`, `<ScribexReplay>`. Published as `scribex-react` | 14.5 KB |
| `@scribex/cli` | `scribex render/fmt/lint/outline/query/diff/patch/commit/replay/history`, PNG via resvg | — |
| `@scribex/cloudflare` | the server, for any Cloudflare account: `DiagramDO` (one Durable Object per diagram, commits in DO SQLite), MCP tools, share links and the replay viewer. Published as `scribex/cloudflare` | — |
| `@scribex/mcp` | scribex.dev: `@scribex/cloudflare` plus rate limits and the site | — |
| `@scribex/excalidraw` | scene → native Excalidraw file (bound elbow arrows, editable labels, notes, frames, highlight) | — |
| `@scribex/bench` | layout benchmark vs ELK and dagre; token, structure and live agent benchmarks vs prose, Mermaid and Excalidraw | — |

Flowchart engine (`parseDoc` + `layoutFlowchart` + SVG): **131.1 KB min / 50.3 KB gzip / 44.5 KB brotli**. Every diagram
kind (`parse` + `layout` + SVG): 172.2 KB min / 67.0 KB gzip / 58.7 KB brotli. elkjs alone is 441 KB gzip. Zero
dependencies, no WASM, no DOM. Run `pnpm size` to measure.

Everything tree-shakes, so a bundle only pays for what it imports. `layoutFlowchart` handles flowcharts and state
diagrams only; `layout` handles every kind. To choose kinds, call
`layoutWith({ sequence: layoutSequence, chart, heatGraph }, doc)`.

## Design

- **Agent writes meaning, engine writes geometry.** No coordinates in the source.
- **Stable ids everywhere** → diff is an O(n) map comparison; patches address nodes by id.
- **One parser for documents and patches.** A patch is the same DSL with `+ ~ -` prefixes and an optional `@base <version>` guard.
- **Ops are the history.** Every change is a commit `{key, parent, version, ops}`; `key` is a hybrid logical clock string that sorts lexicographically in causal order, so logs live in any ordered store and replay is `fold(apply)`.
- **Deterministic everywhere.** Text is measured with bundled Geist metrics (the Helvetica, Arial and Liberation Sans fallbacks are slightly narrower, so text still fits), no `Math.random`, so the same doc gives byte-identical SVG in Workers, Node and browsers, and the same version hash (verified: CLI log and MCP server agree).
- **Layout:** DFS cycle breaking → network-simplex layering (tiers of one-way sibling groups kept in columns) → doubled ranks (edge labels get a real slot) → barycenter + transposition with restarts under a time budget → block placement (maximum-weight straight alignments, rigid group sides) or per-layer QP, whichever scores better → isotonic port assignment, one-bend L routes, orthogonal channel routing. Group boxes are rectangles that never contain foreign nodes.
- **Stable re-layout:** pass the previous scene and ordering starts from it, so edits don't reshuffle the picture.

## Diagram kinds

[View the chart gallery](docs/views/README.md) for line, step and bar charts, stat cards, pack, treemap, sunburst, Sankey, force, density, Voronoi, heatmap, heatgraph and bubbles. The native engine has no D3 dependency. [Hierarchy benchmarks](docs/views/bench.md) compare it with D3.

Flowcharts automatically split identifier-like fallback labels, recap one fully labeled branch, and try closer spacing for oversized small graphs. A diagram with several branches or a loop gets a main-path summary (`Main path: A → B → C · 2 branches · 1 loop`) instead of that one branch; the line is left off when it would not read as a sentence. Explicit spacing, focus and prior layouts constrain those choices. Use `--plain` or `layout(doc, { reading: false })` to turn them off. The CLI linter and MCP reports suggest information to supply when an outcome is missing. Generated cues never enter source or version hashes.

An edge marked `[soft]` (or `[constraint=false]`) is drawn and ignored by ranking and crossing reduction, so a dashed link from a manager to another team's squad does not push a layer down. `color: in`, `color: out` or `color: total` (the default) chooses which connections shade a heatgraph.

`type: chart` draws line, step and bar charts and stat cards from the same text format, so a new day's number is a one-line patch (`~ api [values=182 176 190 248]`):

```text
type: chart
title: p95 latency, last 7 days
x: Mon, Tue, Wed, Thu, Fri, Sat, Sun
y: ms

api: API [values=182 176 190 248 214 205 198]
orders: Orders [values=121 118 131 162 141 137 134]
deploy: Deploy 4.2 [note, at=Thu]
```

![line chart](docs/views/line.png)

Use `pnpm scribex render new.dgm --compare old.dgm -o review.png` for a short change list and visual emphasis. The API accepts `layout(newDoc, { prev: oldScene, compare: oldDoc })`.

Flowcharts and architecture diagrams by default. State diagrams use `[round]` states with `start [initial]` and
`done [final]` (`type: state` is optional and means the same as a flowchart). Add `type: sequence` for a sequence diagram: nodes are participants, edges are messages in order
(`-.->` for replies, `a -> a` for self calls), and groups box participants. Calls that get a reply draw activation
bars, and `loop`, `alt`/`else`, `opt`, `par`/`and`, `critical` and `break` blocks draw frames.

Any diagram can carry sticky notes (`note on api: …`, or `note over a, b: …` in a sequence), `[highlight]` on nodes,
edges and groups, and `focus: a, b` to fade everything else. Notes are placed in free space automatically.

![annotated](docs/checkout-annotated.png)
![states](docs/order-states.png)
![sequence](docs/login-sequence.png)

### Code diagrams

A sequence diagram can bind each message to code: `ref=M1`, `signature="…"`, `types="…"`, `tests="T1 · …"`,
`file=src/api/holds.ts`, `change=new|edited|existing`, `method=…` and `vars=…`. Add `consumers: <participant>` for
who starts the interaction and `goal: …` for the intent. The diagram then draws a *Files, methods and tests* panel
beside the sequence, one row per message under the same ref, and the step player highlights the row of the
current message. A call's file belongs to the participant it calls and a reply's to the participant that answers;
a participant whose files are all `change=existing` is drawn grey and dashed, so the code that changes stands out.
The parser rejects duplicate refs, absolute paths and a file marked both new and edited.
See [`examples/inventory-hold.dgm`](examples/inventory-hold.dgm).

![code diagram](docs/inventory-hold.png)

### Intents: work for parallel agents

Scribex aims to put as many agents to work at once as a plan allows. An intent (one goal, a feature or a change across
several repositories) is a set of diagrams that share a key:

- **The spec**, the high-level design: the one diagram with `intent:` and no `task:`. Mark each message that is work
  to deliver with `[step=S1]`; unmarked messages are context that already exists.
- **One plan per task**, the low-level design: a code diagram (signatures, files, methods, tests) that starts with

```
intent: CHK-42               # the key every diagram of the intent shares
task: receipt                # this task's key
covers: S5, S6               # the spec steps this task delivers
needs: promo, gift           # tasks that must be delivered first (none: start now)
repo: api                    # optional, when the intent spans repositories
owns: test/receipt.test.ts   # files and folders (ending in /) only this task changes
check: pnpm test receipt     # the test that proves this task works on its own
```

`task`, `covers`, `needs`, `repo`, `owns` and `check` are read as settings only after `intent:`, so a flowchart with a
`check: Check stock` step is unaffected. Files bound with `change=new` or `edited` count as owned and files bound with
`change=existing` as read.

`diagram_plan` (MCP), `scribex plan` (CLI) and `planIntent()` (`@scribex/core`) accept the intent only when each task
can go to its own agent and the tasks add up to the spec:

- no cycle of `needs` (the loop is named), no unknown need, one intent key, unique task keys;
- a `check:` on every task, so each one is testable on its own;
- no file or folder that two tasks could change at the same time (the same path in another `repo:` is another file);
- no file a task reads while another task changes it, unless it `needs:` that task, so a dependency the diagrams show
  but `needs:` leaves out is caught;
- no call into a file another task owns to a method that task's design does not define;
- every spec step covered by exactly one task, and no task that covers none.

Every problem is listed at once. Otherwise the plan groups the tasks into waves, lists what is ready given the tasks
already `done`, gives each task's contract (covers, needs, owned files, reads, check), and draws itself as a Scribex
diagram. Hand each agent its own task diagram. [`examples/intent`](examples/intent) is a spec and three tasks, two of
them in the first wave:

```
$ scribex plan examples/intent
intent: CHK-42
3 tasks in 2 waves; up to 2 agents at once
wave 1: gift, promo
wave 2: receipt
ready now: gift, promo
spec: Discounts at checkout (diagram examples/intent/spec.dgm); 6 steps, each covered by one task
```

![intent plan](docs/intent-plan.png)

[`examples/ticketsfour`](examples/ticketsfour) is a larger intent across three repositories (a Python API, a Next.js
site and an Expo app): cancelled events leave Upcoming. Three agents start at once and a fourth follows the API. The
design is illustrative; its file names are examples, not TicketsFour's source.

The planner checks what the diagrams declare. It cannot see a dependency or a file that no diagram mentions, it does
not compare signatures beyond method names, and it does not run the checks.

## Agent workflow (MCP)

Tools: `diagram_create`, `diagram_patch`, `diagram_read` (`outline` | `full` | `neighborhood`), `diagram_query`, `diagram_history`, `diagram_at`,
`diagram_share`, `diagram_check`, `diagram_plan` (see [Intents](#intents-work-for-parallel-agents)). `diagram_query` answers structural questions exactly, so an agent does not have to read a large
diagram and trace edges in its head: `impact` (what breaks if these fail), `depends` (what these rely on), `path` (a shortest
route, optionally avoiding nodes, or none), `between` and `cycles`. Ids can be groups. The same queries run from the CLI as
`scribex query file.dgm impact orders_db`. Several questions can go in one call (`queries` in MCP, one per line on stdin with `scribex query file.dgm -`), which saves a round trip per question. On the CLI, patch lines between questions (`+ a -> b`, `- a`) are a what-if: the questions after them see the change, and the file is not written. See the [structure benchmark](docs/structure-bench.md). Each write returns the new version, what changed, and a quality report with concrete issues
(overlaps, crossings, aspect) so the agent can self-correct.

### Self-hosting (bring your own infrastructure)

`scribex/cloudflare` is the same server scribex.dev runs, for your own Cloudflare account: your Durable Objects hold the
diagrams, share links point at your domain, and your tokens (or your own auth) decide who is calling.

```ts
import { createScribex, type DiagramDO } from 'scribex/cloudflare';
export { DiagramDO } from 'scribex/cloudflare';

const scribex = createScribex<{ DIAGRAMS: DurableObjectNamespace<DiagramDO> }>({ diagrams: env => env.DIAGRAMS });
export default { fetch: async (req, env) => (await scribex.fetch(req, env)) ?? new Response('not found', { status: 404 }) };
```

- `createScribex` serves `/mcp`, `/d/ID.(html|svg|scene.json|log.json|excalidraw)` and the viewer's scripts from your origin,
  and returns null for every other path, so it can live alongside your app (`basePath: '/scribex'` to share a domain).
- Users come from the `SCRIBEX_TOKENS` secret (`name=token` pairs) by default, or from your `user(req, env)` function.
- Already run an MCP server? `registerScribexTools(server, z, { diagrams, user, baseUrl })` adds the tools to an MCP SDK
  `McpServer` (v1 or v2) or Cloudflare `McpAgent`; `scribexTools()` and `callScribexTool()` suit any other framework.
- A complete project is in [`examples/cloudflare`](examples/cloudflare); setup is in the [docs](https://scribex.dev/docs#self-host).

### Access control

- **Self-host.** `wrangler secret put SCRIBEX_TOKENS` with `alice=<token>,bob=<token>` (32+ characters each, e.g.
  `openssl rand -base64 32`). `/mcp` requires `Authorization: Bearer <token>`. With no tokens set, the server answers only on
  localhost and returns 503 elsewhere. A diagram belongs to the token name that created it. Every tool checks ownership, and
  someone else's diagram answers exactly like a missing one, so ids cannot be probed.
- **scribex.dev.** The production Worker keeps the secret name `DGM_TOKENS` (its Durable Object storage was created under that
  name). It currently runs with `DGM_AUTH=off`: callers without a token are the shared user `public`, and anyone who knows a
  diagram id can read and patch it. Ids are 128 random bits. Rate limits still apply. Removing `DGM_AUTH` from `wrangler.jsonc`
  turns token checks back on; that is a deploy decision because it locks out anonymous callers.
- **Ownership when tokens are on.** A diagram belongs to the user who created it. Every tool checks ownership, and someone else's
  diagram answers exactly like a missing one, so ids cannot be probed.
- **Ids** are 128 random bits. With tokens on, knowing an id grants nothing without the owner's token. With authentication off, the id is the only gate.
- **View links** are separate, read-only capabilities: `/d/:id.{svg,scene.json,excalidraw}?k=<key>`, with a 128-bit key per
  diagram. `diagram_create` and `diagram_patch` return a link that expires in 1 hour unless `ttl` is set (seconds, up to 30 days; HMAC-signed `exp`/`sig`). `diagram_share` issues a
  permanent link or a longer one; `rotate` invalidates every earlier link, and `revoke` turns links off. The owner
  can also read with their bearer token. A wrong key, an expired link, a revoked link and a missing diagram all return the same 404.
- **Responses** for views send `no-referrer`, `noindex`, `nosniff`, a locked-down CSP and `private` caching, so links do
  not leak through referrers, search engines or shared caches.
- `test/access.e2e.mjs` checks all of this against a running server (24 checks).

### Deploys

Cloudflare Workers Builds is connected to this repository.

- **`main`** deploys production to `https://scribex.dev` and `https://dgm-mcp.dannyyy-jimenez.workers.dev` (`npx wrangler deploy`). The Worker keeps its original name, `dgm-mcp`, because its Durable Object storage is tied to it; secrets keep their `DGM_` names for the same reason.
- **Other branches and pull requests do not deploy.** Preview builds are off, and so are per-version preview URLs
  (`preview_urls: false`), because the repository is public. CI (`.github/workflows/ci.yml`) still tests every pull request.
- **Skipped changes.** Changes only to `*.md`, `docs/`, `examples/` or `packages/bench/` do not build.

### On a website

`pnpm build:web` builds three bundles in `packages/web/dist/`:

| file | gzip | brotli | what it does |
|---|---:|---:|---|
| `scribex-web.js` | 10.4 KB | 9.4 KB | draws scenes laid out by the server |
| `scribex-web.full.js` | 63.7 KB | 55.3 KB | one file; also parses and lays out inline source, every diagram type |
| `scribex-web.lazy.js` + `chunks/` | 10.8 KB entry | 9.7 KB | as `full`, but loads sequence (3.6 KB gzip) and charts (12.4 KB gzip) only on pages that use them |

For `scribex-web.lazy.js`, serve the whole `dist/` folder, because it imports its chunks by relative path. Every bundle gets a
second minify pass with terser after esbuild (about 8% smaller); `DGM_TERSER=0 pnpm build:web` skips it. Four ways to show a diagram:

```html
<!-- 1. image, no JavaScript (add a <source> with &theme=dark for dark mode) -->
<img src="https://scribex.dev/d/ID.svg?k=KEY" alt="Checkout architecture">

<!-- 2. interactive: server-laid-out scene, live updates that animate in, click events, light/dark, screen-reader text -->
<script type="module" src="scribex-web.js"></script>
<scribex-diagram src="https://scribex.dev/d/ID.scene.json?k=KEY" live="5"></scribex-diagram>

<!-- 3. any past version (each commit's scene is stored, so replay shows exactly what was drawn);
     keys come from /d/ID.log.json, and &compare=1 highlights what that version changed.
     https://scribex.dev/d/ID.html?k=KEY is a ready-made replay viewer; https://scribex.dev/docs#sample builds one -->
<scribex-diagram src="…scene.json?k=KEY&compare=1" at="COMMIT_KEY"></scribex-diagram>

<!-- 4. inline source, laid out in the browser (docs sites, no server); or scribex-web.lazy.js -->
<script type="module" src="scribex-web.full.js"></script>
<scribex-diagram>
  api: API Gateway [api]
  api -> db: reads
</scribex-diagram>
<!-- to show what changed: element.previousSource = oldSource (changes summarized and highlighted) -->
```

The component renders in a shadow root, so page CSS and diagram CSS never collide. It fetches without cookies or referrer,
and fires `scribex-load`, `scribex-select` (`{ id, kind }`) and `scribex-error`. `packages/web/demo/` is a sample docs page showing all
four; `node packages/web/demo/seed.mjs` seeds it from a running server.

![website demo](docs/website-demo.png)

## CLI

The command is `scribex`; `dgm` still works as an alias. Diagram files keep the `.dgm` extension.

```
pnpm scribex render examples/checkout.dgm -o out.png      # or .svg / .json (scene)
pnpm scribex render examples/checkout.dgm --mermaid       # Mermaid source, same content
pnpm scribex lint examples/platform.dgm                    # diagnostics + quality score (+ a direction hint for large flowcharts)
pnpm scribex diff a.dgm b.dgm > change.patch
pnpm scribex patch a.dgm change.patch
pnpm scribex query examples/platform.dgm impact pg     # what breaks if pg fails
printf 'impact pg\ncycles\n' | pnpm scribex query examples/platform.dgm -   # several questions in one call
printf 'impact pg\n- api -> pg\nimpact pg\n' | pnpm scribex query examples/platform.dgm -   # what breaks before and after a change
pnpm scribex plan examples/intent --done promo -o plan.png   # check an intent's split; waves, ready tasks and a plan map
pnpm scribex commit log.jsonl change.patch --actor alice
pnpm scribex replay log.jsonl --frames out/frames          # one SVG per commit, stable layout
```

## Develop

```
pnpm install
pnpm test          # unit + property tests (round-trip, diff/patch, replay determinism, layout invariants)
pnpm bench         # writes docs/bench.md and sample SVGs
pnpm bench:structure  # structure benchmark (offline; --plan / --yes for live)
pnpm size          # bundle sizes
cd packages/mcp && pnpm dev    # local Worker on :8787, POST /mcp
```

See `docs/bench.md` for current numbers and `docs/STATUS.md` for what is not done yet.

## License

MIT. See [LICENSE](LICENSE).
