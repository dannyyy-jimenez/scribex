// Landing sections: human review (embed, share, replay), interop, layout benchmark and getting started.
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const endpoint = 'https://scribex.dev/mcp';

const embed = `<script type="module" src="https://scribex.dev/scribex-web.js"></script>
<scribex-diagram live="5"
  src="https://scribex.dev/d/ID.scene.json?k=KEY">
</scribex-diagram>`;

const share = `# permanent, read-only
diagram_share { id, action: "link" }
# expires in a day
diagram_share { id, action: "link", ttl: 86400 }
# every earlier link stops working
diagram_share { id, action: "rotate" }`;

const replay = `diagram_history { id }
→ v7  "route refunds through ledger"
→ v6  "rename mail worker"
# source at v6, plus the diff to now
diagram_at { id, key }
# pin an embed to v6
<scribex-diagram at="KEY" src="…">`;

export function humanLoop() {
  const card = (title: string, body: string, code: string, label: string) =>
    `<div class="hcard"><h3>${title}</h3><p>${body}</p><pre aria-label="${label}">${code.split('\n').map(l => l.startsWith('#') ? `<u class="c">${esc(l)}</u>` : esc(l)).join('\n')}</pre></div>`;
  return `<section class="block" id="review"><div class="eyebrow">06 / Human in the loop</div>
<h2>Agents patch. <em>People watch it change.</em></h2>
<p class="lead">Every patch is a commit, so a person can follow along live, share a read-only view with the team, and rewind to any version to see what an agent changed and when.</p>
<div class="hgrid">
${card('Embed a live diagram', 'Drop <code>&lt;scribex-diagram&gt;</code> into any page. The server does the layout, the page only draws, and with <code>live</code> each new patch animates in.', embed, 'Embed snippet')}
${card('Share without handing over edits', 'View links are read-only. diagram_create and diagram_patch links expire in 1 hour unless ttl is set. diagram_share makes one permanent or sets a longer expiry, rotate keys to cut off every earlier link, or revoke them all.', share, 'Share actions')}
${card('Replay any version', 'History lists every commit with its message. Read the source at any commit, with the diff to now, or pin an embed to that version.', replay, 'History and replay')}
</div></section>`;
}

export function interop() {
  const items: [string, string][] = [
    ['Mermaid in', 'Paste a Mermaid flowchart (<code>graph</code> or <code>flowchart</code>) and it parses as is. Styling lines are skipped with a warning.'],
    ['Mermaid out', '<code>scribex render --mermaid</code> writes Mermaid with the same content, roles as <code>classDef</code>.'],
    ['Excalidraw', 'Share links include a native <code>.excalidraw</code> file with bound arrows and editable labels.'],
    ['SVG and PNG', 'View links serve SVG in light or dark. The CLI writes SVG or PNG at any scale.'],
  ];
  return `<section class="block" id="interop"><div class="eyebrow">09 / Interop</div>
<h2>Works with <em>what you have</em></h2>
<div class="igrid">${items.map(([t, d]) => `<div><h3>${t}</h3><p>${d}</p></div>`).join('')}</div>
<p class="caption">Mermaid export and PNG come from the CLI: <code>bunx --bun scribex render diagram.dgm --mermaid</code> (or <code>npx</code>). Everything else works through the MCP server.</p></section>`;
}

// docs/bench.md: 11 layered cases, identical node sizes for every engine, scored by the same quality() code.
const engines = [
  { name: 'Scribex', file: 'dgm', score: '75.0', defects: '0', ms500: '53 ms', note: 'Best score on 11 of 11 cases' },
  { name: 'ELK', file: 'elk', score: '71.7', defects: '0', ms500: '461 ms', note: 'Default settings' },
  { name: 'dagre', file: 'dagre', score: '54.0', defects: '3,025', ms500: '988 ms', note: 'Overlaps from 20 nodes up' },
];

export function layoutBenchmark() {
  return `<div class="layoutbench">
<div class="eyebrow">Layout · against ELK and dagre</div>
<h2>Readable at a glance, <em>fast at 1,000 nodes</em></h2>
<p class="lead">Every engine got the same inputs and node sizes, and every layout was scored by the same code for crossings, bends, overlaps, edge length and area. This is the checkout case as each engine drew it.</p>
<div class="engines">${engines.map((e, i) => `<figure${i ? '' : ' class="ours"'}><div class="frame"><img src="/bench/checkout.${e.file}.svg" alt="Checkout flow laid out by ${e.name}" loading="lazy"></div>
<figcaption><b>${e.name}</b><span>Mean score <strong>${e.score}</strong></span><span>Defects <strong>${e.defects}</strong></span><span>500 nodes <strong>${e.ms500}</strong></span><small>${e.note}</small></figcaption></figure>`).join('')}</div>
<p class="caption">The score is our own metric; the per-case numbers are in the <a class="inline" href="/benchmarks/layout">layout benchmark</a>. ELK with tuned settings scores 74.4 but took 4.9 s at 500 nodes and was skipped at 1,000. On the ten cases it finished, Scribex had fewer crossings (2,642 against 3,781). Times are warm medians in Node.</p>
<div class="sizeline"><div><strong>38 KB</strong>Scribex, every diagram kind: parse, layout and SVG (gzip)</div><div><strong>441 KB</strong>elkjs, layout only</div><div><strong>1.6 MB</strong>Mermaid, full</div></div>
<p class="caption">dagre is smaller at 17 KB gzip, but it only does layout. Measured with <code>pnpm size</code>.</p>
</div>`;
}

const claudeCode = `claude mcp add --transport http scribex ${endpoint}`;
const json = `{
  "mcpServers": {
    "scribex": { "type": "http", "url": "${endpoint}" }
  }
}`;

export function start(icon: (k: 'copy') => string) {
  return `<section class="block split" id="mcp"><div><div class="eyebrow">11 / Get started</div><h2>Connect <em>MCP</em></h2>
<p>Scribex runs as a remote MCP server over HTTP. Add it to your client, then ask for a diagram.</p>
<p>Agents write with <code>diagram_create</code> and <code>diagram_patch</code>, ask with <code>diagram_query</code>, and read a compact outline with <code>diagram_read</code>. <code>diagram_check</code> validates source without saving anything.</p>
<p id="access"></p></div>
<div>
<div class="endpoint"><code id="address">${endpoint}</code><button data-copy="address" data-copied="MCP URL copied" aria-label="Copy MCP URL">${icon('copy')}</button></div>
<div class="setup"><div class="toolbar"><b>Claude Code</b><button data-copy="cc" data-copied="Command copied" aria-label="Copy Claude Code command">${icon('copy')}</button></div><pre id="cc">${esc(claudeCode)}</pre></div>
<div class="setup"><div class="toolbar"><b>JSON config · Cursor, Claude Desktop and others</b><button data-copy="cfg" data-copied="Config copied" aria-label="Copy JSON config">${icon('copy')}</button></div><pre id="cfg">${esc(json)}</pre></div>
<p class="caption">Clients that only start local servers can bridge with <code>bunx mcp-remote ${endpoint}</code> or <code>npx mcp-remote ${endpoint}</code>. Share links are read-only.</p>
</div></section>`;
}
