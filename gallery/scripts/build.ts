// Builds the gallery through the dgm MCP server, the way an agent would.
//
//   cd packages/mcp && npx wrangler dev --port 8802     # the same Worker that is deployed
//   pnpm tsx gallery/scripts/build.ts [dir-prefix ...]  # e.g. 07 or 07-oauth-oidc-login
//
// Each scenario folder holds its inputs in steps/: 00-create.dgm, then optional NN-<message>.patch files.
// The script calls diagram_check (self-check), diagram_create, diagram_patch for each patch, diagram_history and
// diagram_read view=full, then fetches the SVG through the view link and rasterises it with Playwright.
// Outputs per folder: diagram.dgm (canonical source read back from the server), diagram.svg, diagram.png,
// mcp-log.md (every tool response) and meta.json (counts, quality, layout time, token sizes).
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { parse } from '../../packages/core/src/index.ts';
import { layout } from '../../packages/layout/src/index.ts';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const MCP = process.env.DGM_MCP ?? 'http://localhost:8802';
const HOST = process.env.DGM_HOST ?? 'dgm.test'; // behave like a remote host, not localhost

const req = createRequire(join(ROOT, '..', 'packages', 'bench', 'package.json'));
const { getEncoding } = req('js-tiktoken') as typeof import('js-tiktoken');
const enc = getEncoding('o200k_base');
const tok = (s: string) => enc.encode(s).length;

let rpcId = 0;
async function call(name: string, args: Record<string, unknown>): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${MCP}/mcp`, {
      method: 'POST', headers: { host: HOST, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params: { name, arguments: args } }),
    });
    if (res.status === 429 && attempt < 5) { await new Promise(r => setTimeout(r, 15000)); continue; }
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status} ${await res.text()}`);
    const j = await res.json() as { result?: { content: { text: string }[]; isError?: boolean }; error?: { message: string } };
    if (j.error) throw new Error(`${name}: ${j.error.message}`);
    const t = j.result!.content.map(c => c.text).join('\n');
    if (j.result!.isError) throw new Error(`${name} failed:\n${t}`);
    return t;
  }
}

const field = (t: string, k: string) => new RegExp(`^${k}: (.*)$`, 'm').exec(t)?.[1];
const quality = (t: string) => /^quality .*$/m.exec(t)?.[0] ?? '';
const issues = (t: string) => /^issues: .*$/m.exec(t)?.[0];
const stripLinks = (t: string) => t.replace(/https?:\/\/\S+/g, '<link>');

function layoutMs(src: string): number {
  const { doc } = parse(src);
  layout(doc); // warm up
  const runs: number[] = [];
  for (let i = 0; i < 5; i++) { const t = performance.now(); layout(doc); runs.push(performance.now() - t); }
  runs.sort((a, b) => a - b);
  return Math.round(runs[2] * 10) / 10;
}

async function build(dir: string, browser: import('playwright').Browser) {
  const path = join(ROOT, dir);
  const steps = readdirSync(join(path, 'steps')).sort();
  const create = readFileSync(join(path, 'steps', steps[0]), 'utf8');
  const patches = steps.slice(1).map(f => ({ msg: f.replace(/^\d+-/, '').replace(/\.patch$/, '').replace(/-/g, ' '), text: readFileSync(join(path, 'steps', f), 'utf8') }));
  const log: string[] = [`# ${dir}: MCP session`, '', 'Every tool call made to build this diagram, with the server responses (links elided).', ''];

  const check = await call('diagram_check', { source: create });
  log.push('## diagram_check', '', '```', stripLinks(check), '```', '');
  if (/error:/.test(check)) throw new Error(`${dir}: diagram_check reports errors\n${check}`);

  const created = await call('diagram_create', { source: create });
  const id = field(created, 'id')!;
  const view = /^view.*: (\S+)$/m.exec(created)![1];
  log.push(`## diagram_create (${tok(create)} tokens of source)`, '', '```', stripLinks(created), '```', '');

  const stepsMeta: { msg: string; tokens: number; fullTokens: number; quality: string }[] = [];
  for (const p of patches) {
    const r = await call('diagram_patch', { id, patch: p.text, message: p.msg });
    const full = await call('diagram_read', { id, view: 'full' });
    const fullSrc = full.split('\n').slice(1).join('\n');
    stepsMeta.push({ msg: p.msg, tokens: tok(p.text), fullTokens: tok(fullSrc), quality: quality(r) });
    log.push(`## diagram_patch: ${p.msg} (${tok(p.text)} tokens of patch vs ${tok(fullSrc)} tokens for the full source)`, '',
      '```', p.text.trim(), '```', '', '```', stripLinks(r), '```', '');
  }
  if (patches.length) {
    const hist = await call('diagram_history', { id });
    log.push('## diagram_history', '', '```', hist, '```', '');
  }

  const full = await call('diagram_read', { id, view: 'full' });
  const source = full.split('\n').slice(1).join('\n').trim() + '\n';
  writeFileSync(join(path, 'diagram.dgm'), source);
  const final = patches.length ? (/^quality .*$/m.exec(log.join('\n').split('## diagram_patch').pop()!)?.[0] ?? '') : quality(created);
  const finalIssues = patches.length ? issues(log.join('\n').split('## diagram_patch').pop()!) : issues(created);

  const svgUrl = view.replace(/^https?:\/\/[^/]+/, MCP);
  const res = await fetch(svgUrl);
  if (!res.ok) throw new Error(`${dir}: view link ${res.status}`);
  const svg = await res.text();
  writeFileSync(join(path, 'diagram.svg'), svg);

  const w = Number(/width="([\d.]+)"/.exec(svg)![1]), h = Number(/height="([\d.]+)"/.exec(svg)![1]);
  const page = await browser.newPage({ viewport: { width: Math.ceil(w), height: Math.ceil(h) }, deviceScaleFactor: 2 });
  await page.setContent(`<!doctype html><html><body style="margin:0;background:#fff">${svg}</body></html>`);
  await page.locator('svg').first().screenshot({ path: join(path, 'diagram.png') });
  await page.close();

  const m = /quality ([\d.]+)\/100 · (\d+) nodes · (\d+) edges · (\d+) crossings · (\d+)×(\d+)px/.exec(final)!;
  const meta = {
    dir, title: field(source, 'title') ?? dir, type: field(source, 'type') ?? (/\[[^\]]*\binitial\b/.test(source) ? 'state' : 'flow'),
    score: Number(m[1]), nodes: Number(m[2]), edges: Number(m[3]), crossings: Number(m[4]), width: Number(m[5]), height: Number(m[6]),
    issues: finalIssues ?? null, layoutMs: layoutMs(source), sourceTokens: tok(source), createTokens: tok(create), patches: stepsMeta,
    notes: (source.match(/^note /gm) ?? []).length,
  };
  writeFileSync(join(path, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
  writeFileSync(join(path, 'mcp-log.md'), log.join('\n'));
  console.log(`${dir}: ${final}${finalIssues ? '  ' + finalIssues : ''}  layout ${meta.layoutMs} ms${stepsMeta.length ? `  patches ${stepsMeta.map(s => s.tokens).join('/')} vs full ${meta.sourceTokens} tok` : ''}`);
}

const only = process.argv.slice(2);
const dirs = readdirSync(ROOT).filter(d => /^\d\d-/.test(d) && existsSync(join(ROOT, d, 'steps')))
  .filter(d => !only.length || only.some(o => d.startsWith(o))).sort();
const { chromium } = createRequire(import.meta.url)('playwright') as typeof import('playwright');
const browser = await chromium.launch();
let failed = 0;
for (const d of dirs) {
  try { await build(d, browser); } catch (e) { failed++; console.error(String((e as Error).message ?? e)); }
}
await browser.close();
process.exit(failed ? 1 : 0);
