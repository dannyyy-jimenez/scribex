import { editTrail } from '../src/edits.ts';
import { agentExchanges, whatIf, whatIfLines } from '../src/agents.ts';
import { original } from '../src/edits.ts';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gallery, galleryImage } from '../src/gallery.ts';
import { layout, quality } from '@scribex/layout';

import { expect, it } from 'vitest';
import { parse, patchText, print, versionOf } from '@scribex/core';
import { example, landing } from '../src/landing.ts';

function request(path = '/', method = 'GET', shared = false) {
  return landing(new Request('https://example.org' + path, {method}), path === '/landing.js', shared);
}

it('renders a valid sequence and preserves its exact copyable source', async () => {
  expect(parse(example).diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  const response = request();
  expect(response.headers.get('content-type')).toContain('text/html');
  const html = await response.text();
  const source = html.match(/<pre id="source">([\s\S]*?)<\/pre>/)![1];
  expect(source.replace(/<[^>]+>/g, '')).toBe(example);
  expect(source.match(/<b>/g)).toHaveLength(4);
  expect(html.split('id="code"')[0].match(/class="lt"/g)).toHaveLength(4);
  expect(html).toContain('201 Created');
  expect(html).not.toContain('shared anonymous access');
  expect(await request('/', 'GET', true).text()).toContain('shared anonymous access');
  expect(await request().text()).not.toContain('shared anonymous access');
});

it('serves local controls and handles HEAD without a response body', async () => {
  expect(await request('/', 'HEAD').text()).toBe('');
  expect(request('/', 'POST').status).toBe(405);
  const script = request('/landing.js');
  expect(script.headers.get('content-type')).toContain('javascript');
  expect(await script.text()).toContain('togglePlayback');
});

it('offers a working full-size diagram for every source and limits rendering to known examples', async () => {
  const html = await request().text();
  for (const item of gallery) {
    const {doc, diagnostics} = parse(item.source);
    expect(diagnostics,item.id).toEqual([]);
    expect(quality(layout(doc)),item.id).toMatchObject({nodeOverlaps:0,labelOverlaps:0,edgeThroughNode:0});
    const path = '/examples/'+item.id+'.svg';
    expect(html).toContain('data-view="'+item.id+'"');
    expect(html).toContain('src="'+path+'"');
    const response = galleryImage(path);
    expect(response.headers.get('content-type')).toContain('image/svg+xml');
    expect(await response.text()).toContain('<svg');
  }
  expect(galleryImage('/examples/missing.svg').status).toBe(404);
});

it('shows the mean session times, exact answers and token counts of the repeated runs, where the tools lead at every size', async () => {
  const html = await request().text();
  const report = readFileSync(new URL('../../../docs/structure-bench.md',import.meta.url),'utf8');
  const rows = report.split('\n').filter(row=>/^\| (12|60|300) \| Dec 16, one call \| (tools|prose|mermaid|dgm) \| 3 \|/.test(row));
  expect(rows).toHaveLength(12);
  const labels: Record<string,string> = {tools:'Scribex tools', prose:'Prose', mermaid:'Mermaid', dgm:'Scribex source'};
  for (const row of rows) {
    const [,size,,arm,,exact,,seconds,range,tokens] = row.split('|').map(s=>s.trim());
    const panel = html.split('id="system-'+size+'"')[1].split('class="comparison"')[0];
    expect(panel).toContain(`<span>${labels[arm]}</span><span title="${range} across runs">${seconds}</span><span>${exact}</span><span>${Number(tokens).toLocaleString('en-US')}</span>`);
  }
  expect(html).toContain('<strong>1.5s</strong><h3>faster on average than the quickest read (Mermaid)');
  expect(html).toContain('<strong>22s</strong><h3>faster on average than the quickest read (Scribex source)');
  expect(html).toContain('<strong>101s</strong><h3>faster on average than the quickest read (Mermaid)');
});

it('shows the agents section with the engine’s own replies and no research panel', async () => {
  const html = await request().text();
  expect(html).not.toContain('id="science"');
  expect(html).not.toContain('/compare/');
  expect(html).toContain('<a href="#agents">Agents</a>');
  const section = html.split('<section id="agents"')[1].split('</section>')[0];
  const unescape = (t: string) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&');
  for (const e of agentExchanges()) {
    const panel = unescape(section.split(`data-exchange="${e.id}"`)[1].split('data-exchange=')[0]);
    expect(panel).toContain(e.reply);
    expect(panel).toContain(e.call);
  }
  expect(section.match(/data-agent=/g)).toHaveLength(3);
});

it('prints the what-if example exactly as the CLI does', () => {
  const dir = mkdtempSync(join(tmpdir(), 'scribex-landing-'));
  const file = join(dir, 'receipts.dgm');
  writeFileSync(file, original + '\n');
  const cli = fileURLToPath(new URL('../../cli/src/main.ts', import.meta.url));
  const out = execFileSync(process.execPath, ['--import', 'tsx', cli, 'query', file, '-'], { encoding: 'utf8', input: whatIfLines.join('\n') + '\n' });
  expect(whatIf(parse(original).doc, whatIfLines)).toBe(out);
  expect(readFileSync(file, 'utf8')).toBe(original + '\n');
}, 30_000);

it('replays every displayed patch and rejects reuse without changing the new revision', async () => {
  const {read,edits} = editTrail();
  const html = await request().text();
  let doc = parse(read).doc;
  expect(edits).toHaveLength(3);
  for (const e of edits) {
    expect(e.base).toBe(versionOf(doc));
    const applied = patchText(doc,e.patch);
    expect(applied.ok).toBe(true);
    expect(print(applied.doc)).toBe(e.full);
    const stale = patchText(applied.doc,e.patch);
    expect(stale).toMatchObject({ok:false,ops:[],conflict:{expected:e.base,actual:e.version}});
    expect(print(stale.doc)).toBe(e.full);
    expect(html).toContain(e.version);
    doc = applied.doc;
  }
  const revisions = html.split('data-revision="').slice(1);
  expect(revisions).toHaveLength(4);
  expect(new Set(revisions.map(r=>r.match(/viewBox="(.*?)"/)?.[1])).size).toBe(1);
});

it('matches the edit totals to the benchmark report', async () => {
  const report = readFileSync(new URL('../../../docs/tokens.md',import.meta.url),'utf8');
  const rows=report.split('## Edit')[1].split('\n').filter(s=>/^\| [\w-]+ \| .+ \| \d+ \|/.test(s));
  const sum=(col:number)=>rows.reduce((a,row)=>a+Number(row.split('|')[col]),0);
  const html=await request().text();
  expect(html).toContain('Across '+rows.length+' edits');
  expect(html).toContain(sum(3).toLocaleString('en-US')+' Scribex patch tokens versus '+sum(4).toLocaleString('en-US'));
});

it('shows the code diagram with every message and its contract row on the same step', async () => {
  const { holdSource } = await import('../src/code.ts');
  expect(holdSource).toBe(readFileSync(new URL('../../../examples/inventory-hold.dgm', import.meta.url), 'utf8').trimEnd());
  const html = await request().text();
  const panel = html.split('id="lesson-code"')[1].split('</article>')[0];
  expect(panel).toContain('Files, methods and tests');
  for (let i = 1; i <= 5; i++) {
    expect(panel).toContain(`data-contract="M${i}" data-step="${i}"`);
    expect(panel).toContain(`>M${i}</button>`);
  }
});

it('shows the intent plan from the real planner, and each task opens its own plan', async () => {
  const { intentSources } = await import('../src/intent.ts');
  expect(Object.keys(intentSources)).toEqual(['spec', 'api', 'web', 'mobile', 'notify']);
  for (const [k, src] of Object.entries(intentSources))
    expect(src).toBe(readFileSync(new URL(`../../../examples/ticketsfour/${k}.dgm`, import.meta.url), 'utf8'));
  const html = await request().text();
  expect(html).toContain('<a href="#plan">Plan</a>');
  expect(html).toContain('.planned .board>svg{min-width:0;width:100%;height:auto}');
  expect(html).toContain('The TicketsFour design is illustrative');
  const panel = html.split('id="lesson-plan"')[1].split('</article>')[0];
  const states = panel.split('data-plan-state="').slice(1).map(s => s.split('class="checkpoints"')[0]);
  expect(states).toHaveLength(3);
  expect(states[0]).toContain('4 tasks in 2 waves; up to 3 agents at once\nwave 1: api, mobile, web\nwave 2: notify\nready now: api, mobile, web');
  expect(states[0]).toContain('spec: TicketsFour · cancelled events leave Upcoming (diagram spec.dgm); 7 steps, each covered by one task');
  expect(states[0]).toContain('Wave 1 · 3 agents in parallel');
  // every task in the map is tagged so a tap can open its plan
  for (const k of ['api', 'web', 'mobile', 'notify']) expect(states[0]).toContain(`data-part="${k}"`);
  expect(states[1]).toContain('ready now: notify\ndone: api, mobile, web');
  expect(states[2]).toMatch(/class="reply refused"[^>]*>this split is not safe to hand to parallel agents yet \(1 problem\):\n- cycle: api -&#62; notify -&#62; api/);

  // one checkpoint and one plan per task, plus the spec; only the spec is open at first
  const checkpoints = panel.split('class="checkpoints"')[1].split('data-design=')[0];
  expect([...checkpoints.matchAll(/data-open="(\w+)"/g)].map(m => m[1])).toEqual(['spec', 'api', 'mobile', 'web', 'notify']);
  expect(checkpoints).toMatch(/<span>Wave 1<\/span><button data-open="api"[^]*data-open="web"[^]*<span>Wave 2<\/span><button data-open="notify"/);
  expect(checkpoints).toContain('<small>api · S1, S2, S4, S6 · pytest tests/test_cancelled_events.py</small>');
  const designs = panel.split('<div class="design coded" data-design="').slice(1);
  expect(designs.map(d => d.slice(0, d.indexOf('"')))).toEqual(['spec', 'api', 'mobile', 'web', 'notify']);
  expect(designs.map(d => / hidden>/.test(d.split('\n')[0]))).toEqual([false, true, true, true, true]);
  expect(designs[0]).toContain('>S7</button>');
  // each task plan is its code diagram: the contract panel, rows on the step of their message
  const api = designs[1];
  expect(api).toContain('Files, methods and tests');
  expect(api).toContain('cancel_event(event_id: UUID, by: User) -&#62; Event');
  for (let i = 1; i <= 7; i++) expect(api).toContain(`data-contract="M${i}" data-step="${i}"`);

  const refuses = html.split('class="refuses"')[1].split('</ul>')[0];
  expect(refuses).toContain('api and search could both change api:app/events/routes.py at the same time');
  expect(refuses).toContain('notify uses api:app/events/service.py, which api changes: add needs: api to notify');
  expect(refuses).toContain('S7 (Mobile → Fan: Cancelled badge and refund note) is covered by no task');
  expect(refuses).toContain("notify calls cancel in api:app/events/service.py, but api&#39;s design has no cancel there");
  expect(refuses).toContain('web: no check:');
});

it('names the toast after what each copy button copied (B-73)', async () => {
  const { JSDOM } = await import('jsdom');
  const html = await request().text();
  const script = await request('/landing.js').text();
  const dom = new JSDOM(html, { url: 'https://example.org/', runScripts: 'outside-only' });
  const { document, navigator } = dom.window;
  const writes: string[] = [];
  let fail = false;
  const clipboard = {
    writeText: async (text: string) => {
      if (fail) throw new Error('denied');
      writes.push(text);
    },
  };
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });
  // The notice clears itself after 2.5s. The assertion is the text that was set, not the timer.
  dom.window.setTimeout = (() => 0) as typeof dom.window.setTimeout;
  dom.window.clearTimeout = (() => {}) as typeof dom.window.clearTimeout;

  // A future example id, a button that names its own toast, and a key with no special case.
  const fixture = (id: string, text: string, copied?: string) => {
    const pre = document.createElement('pre');
    pre.id = id;
    pre.textContent = text;
    const button = document.createElement('button');
    button.dataset.copy = id;
    button.dataset.fixture = '1';
    if (copied) button.dataset.copied = copied;
    document.body.append(pre, button);
    return button;
  };
  const extraButton = fixture('src-extra', 'extra source');
  const noteButton = fixture('note', 'a note', 'Note copied');
  const miscButton = fixture('misc', 'misc');

  const expected: Record<string, string> = {
    source: 'Source copied',
    address: 'MCP URL copied',
    cc: 'Command copied',
    cfg: 'Config copied',
  };
  for (const item of gallery) expected['src-' + item.id] = 'Source copied';

  try { dom.window.eval(script); }
  catch (error) {
    const bound = [...document.querySelectorAll('[data-copy]')].every(node => typeof (node as HTMLButtonElement).onclick === 'function');
    if (!bound) throw error;
  }

  const notice = document.getElementById('notice')!;
  const buttons = [...document.querySelectorAll('[data-copy]')] as HTMLButtonElement[];
  const live = buttons.filter(button => button.dataset.fixture !== '1').map(button => button.dataset.copy).sort();
  expect(live).toEqual(Object.keys(expected).sort());

  async function click(button: HTMLButtonElement) {
    writes.length = 0;
    await button.onclick!(new dom.window.MouseEvent('click'));
    return notice.textContent;
  }

  const liveButtons = buttons.filter(b => b.dataset.fixture !== '1');
  for (const button of liveButtons) {
    const key = button.dataset.copy!;
    expect(await click(button), key).toBe(expected[key]);
    expect(writes, key).toEqual([document.getElementById(key)!.textContent]);
  }
  for (const button of liveButtons) expect(button.dataset.copied, button.dataset.copy).toBe(expected[button.dataset.copy!]);
  expect(await click(extraButton)).toBe('Source copied');
  expect(writes).toEqual(['extra source']);
  expect(await click(noteButton)).toBe('Note copied');
  expect(await click(miscButton)).toBe('Copied');

  fail = true;
  const address = buttons.find(button => button.dataset.copy === 'address')!;
  expect(await click(address)).toBe('Selected. Press Ctrl+C or ⌘C to copy.');
  dom.window.close();
});
