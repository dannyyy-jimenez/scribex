import { describe, expect, it } from 'vitest';
import { diffText, parse, patchText, print } from '@scribex/core';
import { diagnose, layout, type PlotMark, type Scene } from '@scribex/layout';
import { renderSvg } from '@scribex/render-svg';

const lines = `type: chart
title: p95 latency, last 7 days
x: Mon, Tue, Wed, Thu, Fri, Sat, Sun
y: ms

api: API [values=182 176 190 248 214 205 198]
orders: Orders [values=121 118 131 162 141 137 134]
search: Search [values=96 99 94 108 101 97 95]
deploy: Deploy 4.2 [note, at=Thu]`;

const bars = `type: chart
title: Error budget left
y: % 0..100

checkout: Checkout [value=82]
search: Search [value=64]
orders: Orders [value=58]
payments: Payments [value=31, highlight]`;

const cards = `type: chart
uptime: Uptime, 30 days [stat, value=99.94, unit=%, was=99.92, better=up]
p95: p95 latency [stat, value=212, unit=ms, was=194, better=down, values=182 176 190 248 214 205 198]
budget: Error budget | Payments is at 31% [stat, value=63, unit=%, of=100]`;

const mark = (s: Scene, id: string) => s.nodes.find(n => n.id === id)!.plot!;
type Of<K, P = PlotMark> = P extends { kind: infer X } ? K extends X ? P : never : never;
const of = <K extends PlotMark['kind']>(p: PlotMark, kind: K) => { expect(p.kind).toBe(kind); return p as Of<K>; };
const clean = (src: string) => { const r = parse(src); expect(r.diagnostics).toEqual([]); expect(diagnose(r.doc)).toEqual([]); return r.doc; };

describe('type: chart grammar', () => {
  it('reads x: and y: as settings only under type: chart', () => {
    expect(clean(lines).meta).toMatchObject({ type: 'chart', x: 'Mon, Tue, Wed, Thu, Fri, Sat, Sun', y: 'ms' });
    const flow = parse('x: Start\ny: Stop\nx -> y').doc;
    expect([...flow.nodes.keys()]).toEqual(['x', 'y']);
    expect(flow.meta.x).toBeUndefined();
    // a chart node named x is quoted when printed, so it reads back as a node
    const quoted = parse('type: chart\n"x": X [value=3]').doc;
    expect(print(quoted)).toContain('"x": X [value=3]');
    expect([...parse(print(quoted)).doc.nodes.keys()]).toEqual(['x']);
  });

  it('prints marks as bare words and round-trips', () => {
    const doc = clean('type: chart\nx: a, b\ns: S [step, values=1 2]\nr: Limit [rule, value=3, error]');
    const text = print(doc);
    expect(text).toContain('s: S [step, values="1 2"]');
    expect(text).toContain('r: Limit [rule, error, value=3]');
    expect(print(parse(text).doc)).toBe(text);
  });

  it('patches one value, and a patch can move the axis', () => {
    const doc = clean(bars);
    const r = patchText(doc, '~ orders [value=49]\n~ y: % 0..120');
    expect(r.ok && r.problems).toEqual([]);
    expect(r.doc.nodes.get('orders')!.style!.value).toBe('49');
    expect(r.doc.meta.y).toBe('% 0..120');
    expect(diffText(doc, r.doc).trim().split('\n').slice(1)).toEqual(['y: % 0..120', '~ orders [value=49]']);
  });
});

describe('type: chart layout', () => {
  it('draws one path per series with its last value at the line end, spread apart', () => {
    const s = layout(clean(lines));
    const api = of(mark(s, 'api'), 'line'), orders = of(mark(s, 'orders'), 'line'), search = of(mark(s, 'search'), 'line');
    expect(api.end).toMatchObject({ value: '198 ms', name: 'API' });
    expect([api.color, orders.color, search.color]).toEqual([0, 1, 2]);
    expect(api.points).toHaveLength(7);
    expect(api.points[3].tip).toBe('API · Thu · 248 ms');
    const ends = [api, orders, search].map(p => p.end.ly).sort((a, b) => a - b);
    for (let i = 1; i < ends.length; i++) expect(ends[i] - ends[i - 1]).toBeGreaterThanOrEqual(18);
    const grid = of(mark(s, 'plot:grid'), 'grid');
    expect(grid.ticks.map(t => t.label)).toEqual(['0', '100', '200', '300 ms']);
    expect(grid.cats.map(c => c.label)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(of(mark(s, 'deploy'), 'note').x).toBe(grid.cats[3].at);
  });

  it('holds a step until it changes, and places a rule', () => {
    const s = layout(clean('type: chart\nx: a, b, c, d\ny: replicas 0..8\nc: Checkout [step, values=2 4 4 3]\nlimit: Limit [rule, value=7, error]'));
    const c = of(mark(s, 'c'), 'step');
    expect(c.d).toMatch(/^M0 \S+H\S+V\S+H\S+V\S+H\S+V\S+$/);
    expect(c.points.map(p => p.dot)).toEqual([false, true, false, true]);
    expect(of(mark(s, 'limit'), 'rule')).toMatchObject({ text: 'Limit · 7 replicas', critical: true });
  });

  it('greys every bar but the highlighted one, and marks changes against a compared version', () => {
    const s = layout(clean(bars));
    expect(['checkout', 'search', 'orders', 'payments'].map(id => of(mark(s, id), 'bar').dim)).toEqual([true, true, true, false]);
    expect(of(mark(s, 'payments'), 'bar').value).toBe('31%');
    const before = clean(bars.replace('82', '70').replace(', highlight', ''));
    const after = clean(bars.replace(', highlight', '').replace('58', '49') + '\nbilling: Billing [value=77]');
    const c = layout(after, { compare: before });
    expect(of(mark(c, 'checkout'), 'bar').was!.text).toBe('+12% from 70%');
    expect(of(mark(c, 'orders'), 'bar').was!.text).toBe('−9% from 58%');
    expect(of(mark(c, 'billing'), 'bar').was!.text).toBe('new');
    expect(['checkout', 'search', 'orders', 'payments', 'billing'].map(id => of(mark(c, id), 'bar').dim)).toEqual([false, true, false, true, false]);
    expect(c.guide).toEqual(['Checkout · 70 → 82', 'Orders · 58 → 49', 'Added Billing']);
  });

  it('draws a negative bar leftward, with room for its value', () => {
    const s = layout(clean('type: chart\nup: Signups [value=42]\ndown: Churn [value=-17]'));
    const d = of(mark(s, 'down'), 'bar');
    expect(d.len).toBeLessThan(0);
    expect(d.value).toBe('−17');
    expect(d.nameX).toBeLessThan(d.labelW + d.zero + d.len - 30);
  });

  it('lays out stat cards with the change as a word, not colour alone', () => {
    const s = layout(clean(cards));
    expect(of(mark(s, 'uptime'), 'stat').delta).toEqual({ dir: 'up', good: true, text: '+0.02% from 99.92% · better' });
    expect(of(mark(s, 'p95'), 'stat').delta).toEqual({ dir: 'up', good: false, text: '+18 ms from 194 ms · worse' });
    expect(of(mark(s, 'p95'), 'stat').spark).toBeDefined();
    const budget = of(mark(s, 'budget'), 'stat');
    expect(budget.meter).toEqual({ fill: 0.63, text: '63% of 100%' });
    expect(budget.desc).toEqual(['Payments is at 31%']);
    expect(new Set(s.nodes.map(n => n.y)).size).toBe(1);
  });
});

describe('type: chart lint', () => {
  const lint = (src: string) => diagnose(parse(src).doc).map(d => `${d.line}: ${d.message}`);
  it('reports each mistake on its line', () => {
    expect(lint('type: chart\na: A [values=1 2]\nb: B [value=3]')).toEqual(['3: A chart draws bars or series, not both']);
    expect(lint('type: chart\na: A [stat, value=1]\nb: B [value=3]')).toEqual(['3: A chart holds stat cards or a plot, not both']);
    expect(lint('type: chart\nx: a, b\na: A [values=1 2 3]')).toEqual(['3: a has 3 values; x: names 2']);
    expect(lint('type: chart\na: A [values=1 x]')).toEqual(['2: a needs values, as finite numbers']);
    expect(lint('type: chart\nx: a, b\na: A [values=1 2]\nn: Note [note, at=c]')).toEqual(['4: n: at=c is not an x category']);
    expect(lint('type: chart\na: A [value=1]\nb: B [value=2]\na -> b')).toEqual(['4: Charts do not draw edges']);
    expect(lint('type: chart\na: A [stat, value=1, better=left]')).toEqual(['2: a: better must be up or down']);
    expect(lint('type: chart\nx: 1, 2\n' + Array.from({ length: 9 }, (_, i) => `s${i}: S${i} [values=1 2]`).join('\n')))
      .toEqual(['11: 9 series; a chart has eight colours']);
  });
  it('throws the first problem from layout', () => {
    expect(() => layout(parse('type: chart\na: A [values=1 2]\nb: B [value=3]').doc)).toThrow('A chart draws bars or series, not both');
  });
});

describe('type: chart rendering', () => {
  it('draws every kind in both themes without a stray number', () => {
    for (const src of [lines, bars, cards, 'type: chart\ntitle: Empty']) for (const theme of ['light', 'dark']) {
      const svg = renderSvg(layout(parse(src).doc), { theme });
      expect(svg).not.toMatch(/NaN|undefined|Infinity/);
    }
    const svg = renderSvg(layout(parse(lines).doc));
    expect(svg).toContain('.c0{stroke:#257de0}');
    expect(svg).toContain('<title>API · Thu · 248 ms</title>');
    // spacing by dx, not a leading space: resvg (the CLI's PNGs) drops leading spaces in a tspan
    expect(svg).toContain('198 ms<tspan class="ps" dx="4">API</tspan>');
    expect(svg).not.toMatch(/<tspan[^>]*> /);
  });
  it('adds chart styles only to charts', () => {
    expect(renderSvg(layout(parse('a: A\nb: B\na -> b').doc))).not.toContain('.pg{');
  });
});
