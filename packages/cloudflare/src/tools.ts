/** MCP tool definitions. Descriptions are written for the agent: they teach the DSL in a few lines. */
export const DSL_PRIMER = `Scribex syntax (one statement per line):
  direction: right            // down|right|up|left; pick the reading direction deliberately
  title: My diagram
  api: API Gateway | auth, rate limits [api]   // id: Title | description [shape role]
  db: Postgres [db]           // db/database=cylinder (storage role by default)
  // shapes: box round pill cylinder diamond circle hexagon note text
  // roles: external infra compute storage api error (semantic colour; e.g. [pill compute]); no custom colours
  api -> db: reads            // edge with label;  -.-> dashed, ==> thick, <-> both, -- none
  pm -.-> squad [soft]        // drawn, but ignored by ranking and crossing reduction; [constraint=false] is the same
  api -> cache, queue         // fan-out;  a -> b -> c chains
  group backend: Backend [compute] {   // dashed boundary, nestable
    api
  }
Comments: a # followed by a space ("# note"), or // and %% outside quotes. A # glued to text is kept inside a label
(issue #42, #tag, C#). A #word at the start of a line, after an endpoint, or after attributes is read as a comment, and a warning says so.
Annotate and emphasise:
  note on api: 600 req/min per key        // sticky note pinned beside its target(s): note on a, b: ...
  api [highlight]   api -> db [highlight]   group g: G [compute, highlight] {   // emphasis
  focus: api, db                          // dim everything except these (and their notes/edges)
State diagrams: [round] states plus  start [initial]  and  done [final].
State diagrams are flowcharts with [round] states, start [initial] and done [final]; type: state is accepted and optional.
Sequence diagrams: add  type: sequence ; nodes are participants (columns, in order), edges are
messages (rows, in order; -.-> for replies, a -> a for self calls), groups box participants.
Calls answered by a reply get activation bars automatically. Bind a message to code with file=… change=new|edited|existing
(a call's file is the receiver's, a reply's the sender's); a participant whose files are all existing draws grey and dashed.
  note over web, api: text    note right of api: text    // placed after the previous message
  loop retry: every 5s {  ...messages...  }              // also opt, par, critical, break
  alt ok: valid {  ...  } else bad: invalid {  ...  }    // par ... } and label { ... }
Step-by-step flows (user journeys, slice flows, pipelines with checks) read best with direction: right, each lane a
row and its error exits hanging under their checks; architectures and hierarchies with the default down.
For a first draft, use the reader’s vocabulary and a specific title. Give each step a short name,
put its action or units after | and label decision exits with known conditions. Keep IDs stable
when renaming. The renderer recaps one labelled fork, or the main path plus a branch and loop count when there are several. Avoid guessing missing facts.
Intents (work for parallel agents): draw the goal once as a spec, then split it into one code diagram per task.
  spec:  intent: CHK-42  (no task:)  and mark the messages to build  cart -> promo: apply code [step=S1]
  task:  intent: CHK-42  task: promo  covers: S1, S2  needs: gift  repo: api  owns: src/promo.ts, test/  check: pnpm test promo
Only after intent: are task/needs/repo/owns/check/covers read as settings. Code bindings with change=new|edited count
as owned files, change=existing as read. Then call diagram_plan with the spec's and the tasks' ids for the waves.
For weighted hierarchies use type: pack, treemap or sunburst and one positive [value=42] per leaf.
For a matrix use type: heatmap with nodes like a: Row name [column=Q1, value=42].
For line, step and bar charts and stat cards use type: chart, then x: Mon, Tue, Wed (categories) and y: ms 0..300 (unit, optional range).
  series: api: API [values=182 176 190]  [step, values=…] holds a value  rule: limit: Limit [rule, value=250, error]  note: n: Deploy [note, at=Tue]
  bars:   checkout: Checkout [value=82]  ([highlight] greys the rest)    cards: p95: p95 latency [stat, value=212, unit=ms, was=194, better=down, values=…, of=…]
  One kind per chart: series (with rules and notes), bars (with rules), or cards. Change a value with ~ api [values=…].
Use type: heatgraph for flows shaded by degree (color: in, out or total) or [value=42]. Layout is automatic. A force graph past about 10 connected nodes is a poor fit; prefer heatgraph or a flowchart.
Limits: 5,000 nodes, 12,000 edges, 2,000 groups, nesting depth 32. A dense flowchart is rejected at any size (about 6 edges per node, and tighter as it grows).
diagram_create and diagram_patch view links expire in 1 hour unless ttl is set (seconds, up to 30 days). diagram_share issues a permanent link or a longer one.`;

export const PATCH_PRIMER = `Patch syntax (same DSL, prefixed):
  @base <version>             // optional guard; rejected if the diagram moved on
  + cache: Redis [db]         // add (or update) a node
  + api -> cache: lookups     // add an edge
  ~ db: Postgres 16           // change label (only fields you write change)
  ~ api [pill]                // change shape
  ~ api [error]               // change role
  ~ api -> db:                // clear an edge label
  - legacy                    // delete node (and its edges)
  - api -> db                 // delete edge
  ~ api -> db#2: retry        // parallel edges are addressed as a -> b#2, #3, ...
  + s -> s: validate [after=api->db]  // insert a sequence message after another (before= inserts ahead of it)
  + note on db: p99 12 ms     // add a sticky note
  ~ api [highlight]           // emphasise;  ~ api [-highlight] removes it
  direction: down             // change a setting`;

/** `anonymous` is a server with authentication off: every caller shares one user, so "private" would be false. */
export function createDescription(anonymous = false): string {
  const privacy = anonymous
    ? 'On a server with authentication off, every anonymous caller is the shared user public, so anyone who knows the id can read and patch the diagram. Ids are 128 random bits; treat them as secrets.'
    : 'Diagrams are private to the caller.';
  return `Create a stored diagram from Scribex source. Returns its id, version, a view link, and a layout quality report. The view link expires in 1 hour unless ttl is set (seconds, up to 30 days). diagram_share issues a permanent link, or a longer one. ${privacy}\n\n${DSL_PRIMER}`;
}

export const TOOLS = [
  {
    name: 'diagram_create',
    description: createDescription(false),
    inputSchema: { type: 'object', properties: { source: { type: 'string' }, title: { type: 'string' }, ttl: { type: 'number' } }, required: ['source'] },
  },
  {
    name: 'diagram_patch',
    description: `Edit a stored diagram with a small patch instead of resending it. Returns the new version, what changed, the quality report, and a view link. The view link expires in 1 hour unless ttl is set (seconds, up to 30 days). diagram_share issues a permanent link, or a longer one.\n\n${PATCH_PRIMER}`,
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, patch: { type: 'string' }, message: { type: 'string' }, ttl: { type: 'number' } }, required: ['id', 'patch'] },
  },
  {
    name: 'diagram_read',
    description: 'Read a stored diagram. view=outline (default: ids, labels, groups and degrees; cheapest), full (canonical source), or neighborhood (source of the nodes within depth hops of around). For impact, dependencies, routes or loops use diagram_query instead of reading.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' }, view: { type: 'string', enum: ['outline', 'full', 'neighborhood'] },
        around: { type: 'array', items: { type: 'string' } }, depth: { type: 'number' },
      },
      required: ['id'],
    },
  },
  {
    name: 'diagram_query',
    description: 'Answer a structural question exactly instead of reading the whole diagram. Arrows mean "uses": a -> b means a depends on b. op=impact: everything that depends on nodes, directly or transitively (what breaks if they fail). op=depends: everything nodes rely on. op=path: a shortest route from one of from to one of to, or none. op=between: every node on some route from from to to. op=cycles: loops of mutual dependency. avoid excludes nodes from routes (e.g. is there a path that skips auth). depth limits hops. Ids may be node or group ids (a group means all its members); get ids from diagram_read view=outline. Results list ids grouped by hop count. To ask several questions at once, pass queries: a list of up to 20 {op, nodes, from, to, avoid, depth}; one call answers them all, under numbered headings.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' }, op: { type: 'string', enum: ['impact', 'depends', 'path', 'between', 'cycles'] },
        nodes: { type: 'array', items: { type: 'string' } }, from: { type: 'array', items: { type: 'string' } },
        to: { type: 'array', items: { type: 'string' } }, avoid: { type: 'array', items: { type: 'string' } }, depth: { type: 'number' },
        queries: {
          type: 'array', maxItems: 20,
          items: {
            type: 'object',
            properties: {
              op: { type: 'string', enum: ['impact', 'depends', 'path', 'between', 'cycles'] },
              nodes: { type: 'array', items: { type: 'string' } }, from: { type: 'array', items: { type: 'string' } },
              to: { type: 'array', items: { type: 'string' } }, avoid: { type: 'array', items: { type: 'string' } }, depth: { type: 'number' },
            },
            required: ['op'],
          },
        },
      },
      required: ['id'],
    },
  },
  {
    name: 'diagram_history',
    description: 'List commits (sortable key, version, op count, message). Use a key with diagram_at to read any past version.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, limit: { type: 'number' } }, required: ['id'] },
  },
  {
    name: 'diagram_at',
    description: 'Source of a stored diagram as of a commit key (replay). Also returns the diff from that version to the current one.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, key: { type: 'string' } }, required: ['id', 'key'] },
  },
  {
    name: 'diagram_share',
    description: 'Read-only view links for a diagram (SVG, a scene for the @scribex/web renderer, Excalidraw). action=link returns the permanent link (anyone holding it can view; nobody can edit), or with ttl (seconds, up to 30 days) a link that expires. action=rotate replaces the keys so every earlier link stops working; action=revoke turns links off until the next rotate. Only share a permanent link when the user asks to publish or embed the diagram.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, action: { type: 'string', enum: ['link', 'rotate', 'revoke'] }, ttl: { type: 'number' } },
      required: ['id'],
    },
  },
  {
    name: 'diagram_plan',
    description: `Plan an intent for parallel agents. Pass the ids of the stored diagrams that make up one intent: its spec (the high-level design: the one diagram with intent: and no task:, whose messages to build carry [step=S1]) and one code diagram per task (or unsaved sources), and done for tasks whose checks already pass. Each task names task: and check:, covers: (the spec steps it delivers), needs: (tasks it waits for), owns: (files only it changes) and repo: when the intent spans repositories. The plan is rejected, with every problem listed, when agents could collide or the split does not match the spec: a cycle of needs, an unknown need, a task without a check, two tasks that could change the same file at once, a task that reads a file another task changes without needing it, a call into another task's file to a method that task's design does not define, or a spec step covered by no task or by two. Otherwise it returns the waves (every task in a wave can be handed to its own agent at the same time), the tasks ready now, each task's contract (covers, needs, owned files, check), and the plan as Scribex source to diagram_create and share. Hand each agent its task diagram: it is that task's low-level plan. Split so the first wave is as wide as the work allows; never drop a real need to widen it.`,
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' } }, sources: { type: 'array', items: { type: 'string' } },
        done: { type: 'array', items: { type: 'string' } },
      },
    },
  },
  {
    name: 'diagram_check',
    description: `Validate and lay out Scribex source without storing it. Returns diagnostics (with fix hints) and the quality report; set svg=true to also get the SVG.\n\n${DSL_PRIMER}`,
    inputSchema: { type: 'object', properties: { source: { type: 'string' }, svg: { type: 'boolean' } }, required: ['source'] },
  },
] as const;
