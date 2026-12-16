// /docs: how to connect, share, embed and replay; /docs/sample.html: a standalone page a consumer can copy.
import { player } from '@scribex/cloudflare/toolkit';

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const code = (label: string, body: string) => `<div class="setup"><div class="toolbar"><b>${label}</b></div><pre>${esc(body)}</pre></div>`;

const selfWrangler = `// wrangler.jsonc
{
  "name": "my-scribex",
  "main": "src/worker.ts",
  "compatibility_date": "2025-09-01",
  "durable_objects": { "bindings": [{ "name": "DIAGRAMS", "class_name": "DiagramDO" }] },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["DiagramDO"] }],
  "routes": [{ "pattern": "diagrams.example.com", "custom_domain": true }]
}`;

const selfWorker = `// src/worker.ts
import { createScribex, type DiagramDO } from 'scribex/cloudflare';
export { DiagramDO } from 'scribex/cloudflare'; // one Durable Object per diagram

interface Env { DIAGRAMS: DurableObjectNamespace<DiagramDO>; SCRIBEX_TOKENS?: string }

const scribex = createScribex<Env>({ diagrams: env => env.DIAGRAMS });

export default {
  // /mcp, /d/ID.(html|svg|scene.json|log.json|excalidraw); null for anything else
  fetch: async (req: Request, env: Env) => (await scribex.fetch(req, env)) ?? new Response('not found', { status: 404 }),
};`;

const selfShell = `bun add scribex
bunx wrangler secret put SCRIBEX_TOKENS   # alice=<32+ char token>,bob=<token>
bunx wrangler deploy`;

const ownServer = `// an MCP server you already run, e.g. Cloudflare's McpAgent
import { McpAgent } from 'agents/mcp';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { createScribex, registerScribexTools } from 'scribex/cloudflare';
export { DiagramDO } from 'scribex/cloudflare';

export class MyMCP extends McpAgent<Env, unknown, { login: string }> {
  server = new McpServer({ name: 'my-tools', version: '1.0.0' });
  async init() {
    // ...your own tools...
    registerScribexTools(this.server, z, {
      diagrams: this.env.DIAGRAMS,
      user: () => this.props!.login,          // whoever your auth says is calling
      baseUrl: 'https://diagrams.example.com', // where share links point
      prefix: 'scribex_',                      // optional: scribex_diagram_create, ...
    });
  }
}

// share links and the viewer, without a second MCP endpoint
const links = createScribex<Env>({ diagrams: env => env.DIAGRAMS, mcp: false });

export default {
  fetch: async (req: Request, env: Env, ctx: ExecutionContext) =>
    (await links.fetch(req, env)) ?? MyMCP.serve('/mcp').fetch(req, env, ctx),
};`;

const site = 'https://scribex.dev';

/** The sample page's script, with the origin it should talk to. Kept in one place so /docs shows exactly what runs. */
export const sampleScript = (origin: string) => `const base = '${origin}/demo/checkout'; // your share link, without the extension
const key = '';                                 // and its query, e.g. '?k=…' or '?exp=…&sig=…'

const view = document.querySelector('scribex-diagram');
const list = document.querySelector('ol');
const log = await (await fetch(base + '.log.json' + key)).json();

// compare=1 highlights what each version changed and adds a one-line summary
view.setAttribute('src', base + '.scene.json' + (key ? key + '&' : '?') + 'compare=1');

log.forEach((commit, i) => {
  const item = document.createElement('li');
  const button = document.createElement('button');
  button.textContent = 'v' + (i + 1) + ' · ' + (commit.msg || 'change');
  button.onclick = () => view.setAttribute('at', commit.key); // animates to that version
  item.append(button);
  list.append(item);
});
view.setAttribute('at', log[0].key);

// play: one version every 1.5 seconds
document.querySelector('#play').onclick = () => log.forEach((commit, i) =>
  setTimeout(() => view.setAttribute('at', commit.key), i * 1500));`;

export const sampleHtml = (origin: string) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <title>Scribex replay sample</title>
  <script type="module" src="${origin}/scribex-web.js"></script>
  <style>
    body { font: 15px/1.5 system-ui, sans-serif; max-width: 960px; margin: 40px auto; padding: 0 20px; }
    ol { padding: 0; list-style: none; display: flex; flex-wrap: wrap; gap: 6px; }
    button { font: inherit; padding: 6px 10px; border-radius: 6px; border: 1px solid #ccc; background: #fff; cursor: pointer; }
    scribex-diagram { display: block; margin: 16px 0; }
  </style>
</head>
<body>
  <h1>Checkout service, version by version</h1>
  <button id="play">Play</button>
  <scribex-diagram theme="light"></scribex-diagram>
  <ol></ol>
  <script type="module">
${sampleScript(origin).split('\n').map(l => l ? '    ' + l : l).join('\n')}
  </script>
</body>
</html>
`;

const embed = `<script type="module" src="${site}/scribex-web.js"></script>

<scribex-diagram
  src="${site}/d/ID.scene.json?k=KEY"
  theme="auto"
  live="5"></scribex-diagram>`;

const events = `const view = document.querySelector('scribex-diagram');
view.addEventListener('scribex-load', e => console.log(e.detail.scene.title));
view.addEventListener('scribex-select', e => console.log(e.detail.kind, e.detail.id));
view.addEventListener('scribex-error', e => console.warn(e.detail.message));

view.setAttribute('at', commitKey); // show a past version, animated
view.scene = sceneYouAlreadyHave;   // draw a scene without fetching`;

export const reactVersion = '0.1.11';

const serverExample = `import { ScribexDiagram, ScribexReplay, type Scene } from 'scribex-react';

const link = process.env.DIAGRAM_LINK!; // ${site}/d/ID.html?k=KEY

export default async function Page() {
  // fetched and rendered on the server; the client takes over and polls for edits
  const scene: Scene = await fetch(link.replace('.html', '.scene.json'), { next: { revalidate: 60 } }).then(r => r.json());
  return (
    <>
      <ScribexDiagram scene={scene} src={link} live={10} theme="dark" />
      <ScribexReplay link={link} theme="dark" />
    </>
  );
}`;

const hookExample = `'use client';
import { ScribexDiagram, useScribexHistory } from 'scribex-react';

export function Timeline({ link }: { link: string }) {
  const h = useScribexHistory(link);
  return (
    <div>
      <button onClick={h.play}>{h.playing ? 'Pause' : 'Play'}</button>
      <ScribexDiagram src={link} at={h.at} compare onSelect={t => console.log(t.id)} />
      {h.versions.map((v, i) => (
        <button key={v.key} onClick={() => h.show(i)} aria-current={i === h.index}>{v.msg}</button>
      ))}
    </div>
  );
}`;

const syntax = `title: Checkout service
direction: right

web: Web app | storefront [external]
api: API | auth, routing [api]
group data: Data [storage] {
  db: Postgres | orders
  cache: Redis | sessions
}

web -> api: HTTPS
api -> db, cache
api -.-> web: 201 Created
note on db: every write is logged`;

const patch = `@base 2e753j38hvm
+ queue: Queue | retries [infra]
~ api: API | auth, routing, retries
+ api -> queue: enqueue
- api -> pay`;

const cli = `bunx --bun scribex render checkout.dgm -o checkout.svg
bunx --bun scribex render checkout.dgm --mermaid
bunx --bun scribex diff old.dgm new.dgm
bunx --bun scribex query checkout.dgm impact db

# PNG needs one optional dependency
bun add scribex @resvg/resvg-js
bunx --bun scribex render checkout.dgm -o checkout.png --theme dark

# --bun runs it on Bun (faster start); without it bunx starts Node. Same output either way.
# npm works too: npx scribex …, npm install scribex @resvg/resvg-js`;

const library = `import { parse, layout, renderSvg, diffText } from 'scribex';

const before = parse(source).doc;
const after = parse(edited).doc;
const svg = renderSvg(layout(after), { theme: 'dark' });
console.log(diffText(before, after)); // the patch from one to the other`;

const tools: [string, string][] = [
  ['diagram_create', 'Create a diagram from source. Returns its id, a version, a layout report and a view link that expires in 1 hour unless ttl is set (seconds, up to 30 days).'],
  ['diagram_patch', 'Add, change or remove lines. The view link expires in 1 hour unless ttl is set. Pass @base to fail cleanly if someone else changed it first.'],
  ['diagram_read', 'Read the source, or a compact outline of a large diagram, optionally around some nodes.'],
  ['diagram_query', 'Ask about impact, dependencies, routes between two nodes and loops.'],
  ['diagram_history', 'List versions with their messages.'],
  ['diagram_at', 'A past version as source, with its diff to the current one.'],
  ['diagram_share', 'Issue a permanent or expiring read-only link, or rotate to revoke the old ones.'],
  ['diagram_check', 'Validate and lay out source without saving it.'],
  ['diagram_plan', 'Check an intent split into one diagram per task, then get the waves of tasks that agents can build at the same time.'],
];

const links: [string, string][] = [
  ['/d/ID.html', 'Replay viewer: every version, step through or play, changes highlighted'],
  ['/d/ID.svg', 'Static SVG of the current version (or ?at=KEY for a past one); add &compare=1 to highlight what that version changed'],
  ['/d/ID.scene.json', 'Laid-out scene for <scribex-diagram>; add &compare=1 to highlight what that version changed'],
  ['/d/ID.log.json', 'Versions as [{ key, version, msg }], oldest first'],
  ['/d/ID.excalidraw', 'Editable Excalidraw file with the same layout'],
];

export function guidePage(brand: string, styles: string, docStyles: string, replayStyles: string) {
  const content = `<div class="eyebrow">Docs</div>
<h1>Use Scribex</h1>
<p class="lead">Agents write diagrams through MCP. People open a link and watch them change. This page covers connecting, sharing, embedding and building your own replay.</p>
<div class="toc" role="navigation" aria-label="On this page"><a href="#connect">Connect</a><a href="#replay">Replay</a><a href="#links">Share links</a><a href="#embed">Embed</a><a href="#sample">Sample page</a><a href="#react">React and Next.js</a><a href="#syntax">Syntax</a><a href="#tools">MCP tools</a><a href="#cli">CLI</a><a href="#self-host">Self-host</a></div>

<h2 id="connect">1. Connect an agent</h2>
<p>Scribex is a remote MCP server over HTTP at <code>${site}/mcp</code>. Nothing to install.</p>
${code('Claude Code', `claude mcp add --transport http scribex ${site}/mcp`)}
${code('JSON config · Cursor, Claude Desktop and others', `{\n  "mcpServers": {\n    "scribex": { "type": "http", "url": "${site}/mcp" }\n  }\n}`)}
<p>Clients that only start local servers can bridge with <code>bunx mcp-remote ${site}/mcp</code> (or <code>npx mcp-remote</code>). Then ask: <em>“Diagram our checkout flow, then add a retry queue.”</em></p>

<h2 id="replay">2. Watch a diagram change</h2>
<p>Every patch is a version, so a diagram's history replays the way an agent built it. This is a built-in demo in the same format a shared diagram uses. Press play, or pick a step: the engine animates the move and highlights what changed. <code>&lt;ScribexReplay&gt;</code> in <code>scribex-react</code> is the same player.</p>
${player('/demo/checkout', 'Checkout service · 5 steps')}
<p>Agents get this page as the first view link from <code>diagram_create</code> and <code>diagram_share</code>: <code>${site}/d/ID.html?k=KEY</code>. Open the <a href="/demo/checkout.html">demo on its own page</a>.</p>

<h2 id="links">3. Share links</h2>
<p><code>diagram_create</code> and <code>diagram_patch</code> return a view link that expires in 1 hour. Pass <code>ttl</code> (seconds, up to 30 days) for a longer one. <code>diagram_share</code> issues a permanent link, or one with its own <code>ttl</code>. A link is read-only and carries its own credential: <code>?k=KEY</code> (permanent until rotated) or <code>?exp=…&amp;sig=…</code> (expires). Add <code>&amp;at=KEY</code> for a past version and <code>&amp;theme=dark</code> for the dark theme. Links are not indexed and are never sent on as a referrer.</p>
<table><thead><tr><th>Path</th><th>What you get</th></tr></thead><tbody>${links.map(([p, d]) => `<tr><td><code>${p}</code></td><td>${esc(d)}</td></tr>`).join('')}</tbody></table>
<p>Use <code>diagram_share</code> with <code>action=rotate</code> to revoke every earlier link.</p>

<h2 id="embed">4. Embed in your site</h2>
<p>One script and one element. It fetches the laid-out scene, draws it with the same renderer as this site, and animates edits in when <code>live</code> polls.</p>
${code('HTML', embed)}
<table><thead><tr><th>Attribute</th><th>Meaning</th></tr></thead><tbody>
<tr><td><code>src</code></td><td>A <code>.scene.json</code> link</td></tr>
<tr><td><code>theme</code></td><td><code>light</code>, <code>dark</code> or <code>auto</code> (follows the system)</td></tr>
<tr><td><code>live</code></td><td>Seconds between refreshes. Edits animate in</td></tr>
<tr><td><code>at</code></td><td>A version key from <code>.log.json</code>. Changing it animates to that version</td></tr></tbody></table>
${code('JavaScript', events)}
<p>With a bundler, <code>bun add scribex-web</code> (or <code>npm install scribex-web</code>) and <code>import 'scribex-web'</code> instead of the script tag. The script is served from this site at <code>/scribex-web.js</code> with open CORS. <code>scribex-web.full.js</code> and <code>scribex-web.lazy.js</code> also lay out inline source; they ship in the npm package (<code>scribex-web/dist</code>) and are not hosted here. Put the source inside the element instead of <code>src</code>. To show what changed, set the element's <code>previousSource</code> property to the previous version's source.</p>

<h2 id="sample">5. Build your own replay</h2>
<p>A replay is the log plus one attribute. This is the whole <a href="/docs/sample.html">sample page</a>: save it as an HTML file, swap in your link, and open it.</p>
${code('sample.html', sampleHtml(site))}

<h2 id="react">6. React and Next.js</h2>
<p><code>scribex-react</code> wraps the same renderer for React 18 and 19: a diagram component, a history hook and a ready-made player. It is a client component, safe to import from Server Components in the Next.js App Router and from the Pages Router. React is its only dependency (9.2 KB gzip).</p>
${code('Install', 'bun add scribex-react\n# or: npm install scribex-react')}
${code('app/diagram/page.tsx · Server Component', serverExample)}
<p>Passing <code>scene</code> renders the SVG on the server, so the first paint already shows the diagram and nothing shifts when the client takes over. With <code>src</code> and <code>live</code> it then polls, and edits animate in. With only <code>src</code>, it fetches in the browser. A share link is a read key: pass only <code>scene</code> if the link itself should stay on the server.</p>
${code('A custom player · Client Component', hookExample)}
<table><thead><tr><th>Export</th><th>What it is</th></tr></thead><tbody>
<tr><td><code>&lt;ScribexDiagram&gt;</code></td><td><code>src</code>, <code>scene</code>, <code>at</code>, <code>compare</code>, <code>theme</code>, <code>live</code>, <code>animate</code>, <code>fallback</code>, <code>onLoad</code>, <code>onSelect</code>, <code>onError</code>, <code>className</code>, <code>style</code></td></tr>
<tr><td><code>&lt;ScribexReplay&gt;</code></td><td>The player above, for a share link in any form: the diagram, the current step and what it did, a track with one segment per step and a run log. Light or dark to match <code>theme</code>; arrow keys step, space plays. <code>link</code>, <code>interval</code>, <code>start</code>, <code>compare</code>, <code>title</code> (a small label above), <code>unstyled</code>, plus the diagram props. Retune colours with <code>--scribex-accent</code>, <code>--scribex-ink</code>, <code>--scribex-muted</code>, <code>--scribex-rule</code>, <code>--scribex-bg</code>; parts carry <code>data-scribex-*</code> attributes for your CSS</td></tr>
<tr><td><code>useScribexHistory(link)</code></td><td><code>{ versions, index, at, playing, error, show, next, previous, play, pause }</code></td></tr>
<tr><td><code>viewUrl(link, kind)</code></td><td>Any view of a share link, e.g. <code>viewUrl(link, 'svg', { at })</code>. Client code only: the package is a client module, so Server Components can render its components but not call its functions</td></tr></tbody></table>

<h2 id="syntax">7. Syntax</h2>
<p>A node is <code>id: Title | detail [role]</code>. Roles color the node: <code>api</code>, <code>compute</code>, <code>storage</code>, <code>infra</code>, <code>external</code>, <code>error</code>. Colour always comes from the role, so every diagram reads the same way: <code>[fill=…]</code> and Mermaid <code>style</code> or <code>classDef</code> lines become the nearest role, with a warning. <code>-&gt;</code> is a call, <code>-.-&gt;</code> a reply, and <code>a -&gt; b, c</code> fans out. Groups nest, and <code>type:</code> switches to sequence diagrams and charts. A <code>#</code> followed by a letter or digit is kept (<code>issue #42</code>, <code>#tag</code>). A <code>#</code> followed by a space is a comment, and so is <code>//</code> outside quotes. See the <a href="/#syntax">walkthrough</a> and the <a href="/#examples">examples</a>.</p>
${code('checkout.dgm', syntax)}
<p>A patch is the same syntax with a prefix per line: <code>+</code> adds, <code>~</code> changes, <code>-</code> removes. Anything not mentioned stays where it was. <code>@base</code> makes the patch fail cleanly if the diagram changed since that version.</p>
${code('patch', patch)}

<h2 id="tools">8. MCP tools</h2>
<table><thead><tr><th>Tool</th><th>What it does</th></tr></thead><tbody>${tools.map(([t, d]) => `<tr><td><code>${t}</code></td><td>${esc(d)}</td></tr>`).join('')}</tbody></table>

<h2 id="cli">9. CLI and packages</h2>
<table><thead><tr><th>Package</th><th>What it is</th></tr></thead><tbody>
<tr><td><a href="https://www.npmjs.com/package/scribex"><code>scribex</code></a></td><td>The engine: parse, diff, patch, replay, query, layout, and SVG, Excalidraw and Mermaid export. Also the <code>scribex</code> command. No dependencies; runs in Node 20+, Workers, Deno, Bun and browsers. <code>scribex/cloudflare</code> is the server, to <a href="#self-host">run on your own account</a></td></tr>
<tr><td><a href="https://www.npmjs.com/package/scribex-web"><code>scribex-web</code></a></td><td><code>&lt;scribex-diagram&gt;</code> and <code>mount()</code> for any page</td></tr>
<tr><td><a href="https://www.npmjs.com/package/scribex-react"><code>scribex-react</code></a></td><td>React and Next.js components, with version replay</td></tr></tbody></table>
<p>Every version is published from this repository's release workflow with npm provenance, which links it to the commit and workflow that built it, and is approved by a maintainer with two-factor authentication.</p>
${code('Shell', cli)}
${code('JavaScript', library)}
<p>The CLI writes SVG or PNG, converts to Mermaid with <code>--mermaid</code>, and highlights what changed since an older file with <code>--compare old.dgm</code>. Excalidraw files come from share links. MIT licensed.</p>
<h2 id="self-host">10. Run it on your own Cloudflare account</h2>
<p>Everything scribex.dev does ships in <code>scribex/cloudflare</code>, the same code this site runs on: the Durable Object that stores each diagram, the MCP tools, share links and the replay viewer. Deploy it to your own account and diagrams live in your Durable Objects, links point at your domain, and your tokens or your own auth decide who is calling.</p>
${code('Deploy', selfShell)}
${code('wrangler.jsonc', selfWrangler)}
${code('src/worker.ts', selfWorker)}
<p>Connect agents to <code>https://YOUR-DOMAIN/mcp</code> with <code>Authorization: Bearer &lt;token&gt;</code>. Each diagram belongs to the token name that created it. Without <code>SCRIBEX_TOKENS</code> the endpoint only answers on localhost, so <code>wrangler dev</code> works with no setup. To share a domain with an app, pass <code>basePath: '/scribex'</code>. For other sign-ins, pass <code>user(req, env)</code>: it returns the caller's name, null for 401, or a Response (a 429 from your rate limiter, say). The viewer's script is served from your origin, so pages need no third-party hosts.</p>
<p>Already run an MCP server? Add the tools to it instead. <code>registerScribexTools</code> works with the MCP SDK's <code>McpServer</code> and with Cloudflare's <code>McpAgent</code>. For other frameworks, <code>scribexTools()</code> returns the JSON Schema definitions and <code>callScribexTool(name, args, context)</code> runs one.</p>
${code('Add to your MCP server', ownServer)}
<p>A complete project is in <a href="https://github.com/dannyyy-jimenez/scribex/tree/main/examples/cloudflare">examples/cloudflare</a>.</p>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" type="image/svg+xml" href="/icon.svg"><link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="canonical" href="${site}/docs"><meta name="description" content="Connect Scribex to an agent, share read-only links, embed live diagrams and replay every version.">
<title>Docs · Scribex</title>
<style>${styles}${docStyles}${replayStyles}.doc table{display:block;max-width:100%;overflow-x:auto}.doc td:last-child{white-space:normal;min-width:180px}.doc td code{overflow-wrap:anywhere}.toc{display:flex;flex-wrap:wrap;min-width:0;gap:8px 18px;margin-top:24px;font-size:14px}.toc a{color:var(--muted)}.doc .setup pre{max-height:none}</style></head>
<body><header><div class="wrap bar">${brand}<a href="/#mcp" class="connect">Connect MCP</a></div></header>
<main class="wrap doc">${content}</main>
<footer class="wrap">${brand}<a href="/">Home</a><a href="/benchmarks">Benchmarks</a></footer>
<script type="module" src="/scribex-web.js"></script><script type="module" src="/replay.js"></script></body></html>`;
}
