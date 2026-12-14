import { editTrail } from '../src/edits.ts';
import { lessons, sources } from '../src/research.ts';
import { readFileSync } from 'node:fs';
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

it('shows the mean session times, exact answers and token counts of the repeated runs, including the small-system loss', async () => {
  const html = await request().text();
  const report = readFileSync(new URL('../../../docs/structure-bench.md',import.meta.url),'utf8');
  const rows = report.split('\n').filter(row=>/^\| (12|60|300) \| Larger model \| (tools|prose|mermaid|dgm) \| 3 \|/.test(row));
  expect(rows).toHaveLength(12);
  const labels: Record<string,string> = {tools:'Scribex tools', prose:'Prose', mermaid:'Mermaid', dgm:'Scribex source'};
  for (const row of rows) {
    const [,size,,arm,,exact,,seconds,range,tokens] = row.split('|').map(s=>s.trim());
    const panel = html.split('id="system-'+size+'"')[1].split('class="comparison"')[0];
    expect(panel).toContain(`<span>${labels[arm]}</span><span title="${range} across runs">${seconds}</span><span>${exact}</span><span>${Number(tokens).toLocaleString('en-US')}</span>`);
  }
  expect(html).toContain('2s</strong><h3>longer');
  expect(html).toContain('103s</strong><h3>saved');
});

it('matches each Mermaid export to the same ordered Scribex calls and replies', async () => {
  const html = await request().text();
  expect(lessons).toHaveLength(6);
  for (const lesson of lessons) {
    const {doc,diagnostics} = parse(sources(lesson).scribex);
    expect(diagnostics).toEqual([]);
    const asset = readFileSync(new URL('../public/compare/'+lesson.id+'.svg',import.meta.url),'utf8');
    const labels = [...asset.matchAll(/class="messageText"[^>]*>([^<]*)</g)].map(m=>m[1]);
    const routes = [...asset.matchAll(/class="messageLine(\d)" data-et="message"[^>]*data-from="([^"]+)" data-to="([^"]+)"/g)];
    const edges = [...doc.edges.values()];
    expect(labels).toEqual(edges.map(e=>e.label));
    expect(routes.map(([,line,from,to])=>[from,to,line==='1'])).toEqual(edges.map(e=>[e.from,e.to,e.line==='dashed']));
    for (const participant of doc.nodes.values()) expect(asset).toContain('>'+participant.label+'<');
    const panel = html.split('id="lesson-'+lesson.id+'"')[1].split('</article>')[0];
    expect(panel).toContain(lesson.url);
    expect(panel.match(/data-answer="true"/g)).toHaveLength(1);
    expect(panel.match(/data-caption=/g)).toHaveLength(edges.length);
    edges.forEach((_,i)=>expect(panel.split('data-step="'+(i+1)+'"')).toHaveLength(3));
  }
});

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
