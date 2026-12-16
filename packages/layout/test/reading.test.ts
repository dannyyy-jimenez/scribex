import { expect, it } from 'vitest';
import { parse, print, diffText, patchText, versionOf } from '@scribex/core';
import { layout, quality, readingHints } from '@scribex/layout';
import { renderSvg } from '@scribex/render-svg';

const source = 'order_service -> retryQueue: timeout\norder_service -> done: paid';

it('expands fallback labels and repeats the decision without touching source or versions', () => {
  const { doc } = parse(source);
  const hash = versionOf(doc);
  const s = layout(doc);
  expect(s.guide?.join(' ')).toContain('timeout → retry Queue');
  expect(s.nodes.find(n => n.id === 'order_service')?.lines).toEqual(['order service']);
  expect(layout(doc, { reading: false }).guide).toBeUndefined();
  expect(versionOf(doc)).toBe(hash);
  expect(print(doc)).toContain('order_service');
});

it('never invents an outcome and escapes the recap', () => {
  const { doc } = parse('check [diamond]\ncheck -> b: pass\ncheck -> c');
  const scene = layout(doc);
  expect(scene.guide).toBeUndefined();
  expect(readingHints(doc, scene).join()).toContain('check');
  const svg = renderSvg(layout(parse(source.replace('paid', '<script>')).doc));
  expect(svg).not.toContain('<script>');
});

it('highlights a semantic change only in the comparison view', () => {
  const a = parse(source).doc;
  const b = parse(source + '\nretryQueue: Recover').doc;
  const patch = diffText(a, b);
  const after = layout(b, { prev: layout(a), compare: a });
  expect(after.nodes.filter(n => n.style?.highlight).map(n => n.id)).toEqual(['retryQueue']);
  expect(after.guide?.join()).toContain('Recover');
  expect(layout(b).nodes.some(n => n.style?.highlight)).toBe(false);
  expect(patchText(a, patch).version).toBe(versionOf(b));
  expect(diffText(a, b)).toBe(patch);
});

it('preserves edge direction in diffs and reports deletions', () => {
  const a = parse('a -- b').doc;
  const b = parse('a -- b\nb -- c').doc;
  expect(layout(b, { compare: a }).guide?.join()).toContain('b — c');
  expect(layout(a, { compare: b }).guide?.join()).toContain('Removed c');
});

it('names label changes in words, never in source syntax', () => {
  const said = (x: string, y: string) => layout(parse(y).doc, { compare: parse(x).doc }).guide!.join(' ');
  expect(said('db: Postgres', 'db: Postgres | orders, users')).toBe('Postgres · added orders, users');
  expect(said('db: Postgres | orders', 'db: Postgres')).toBe('Postgres · removed orders');
  expect(said('db: Postgres | orders', 'db: Postgres | orders, users')).toBe('Postgres · orders → orders, users');
  expect(said('db: Postgres | orders', 'db: Aurora | orders')).toBe('Renamed Postgres → Aurora');
  const c = layout(parse('a -> b\na -> c').doc, { compare: parse('a -> b\nx: X').doc });
  expect(c.changes).toEqual([{ kind: 'added', lines: ['c'] }, { kind: 'added', lines: ['a → c'] }, { kind: 'removed', lines: ['X'] }]);
  expect(c.guide).toEqual(['Added c', 'Added a → c', 'Removed X']);
  const s = layout(parse('db: Postgres | orders').doc, { compare: parse('db: Postgres').doc });
  expect(s.nodes.find(n => n.id === 'db')?.style?.highlight).toBe('true');
});

it('uses contiguous cells and preserves a missing cell', () => {
  const s = layout(parse('type: heatmap\na: A [column=X,value=1]\nb: B [column=X,value=2]\nc: A [column=Y,value=3]').doc);
  const [a, b, c] = s.nodes.filter(n => n.cell);
  expect(a.x + a.w).toBe(c.x);
  expect(a.y + a.h).toBe(b.y);
  expect(renderSvg(s)).toContain('crispEdges');
});

for (const kind of ['treemap', 'pack', 'sunburst']) {
  it(kind + ' encodes proportional values and keeps nested leaves within their parent', () => {
    const src = 'type: ' + kind + '\ngroup outer: Outer {\ngroup inner: Inner {\na: A [value=4]\nb: B [value=1]\n}\n}';
    const s = layout(parse(src).doc);
    const [a, b] = ['a', 'b'].map(id => s.nodes.find(n => n.id === id)!);
    const g = s.nodes.find(n => n.id === 'group:inner')!;
    if (kind === 'pack') {
      expect((a.w / b.w) ** 2).toBeCloseTo(4);
      for (const n of [a, b]) expect(Math.hypot(n.x + n.w / 2 - g.x - g.w / 2,
        n.y + n.h / 2 - g.y - g.h / 2) + n.w / 2).toBeLessThanOrEqual(g.w / 2);
    } else if (kind === 'sunburst') {
      const [i, r, u, v] = a.mark!.sector!, [, , w, z] = b.mark!.sector!;
      expect(i).toBeCloseTo(g.mark!.sector![1]);
      expect(r).toBeCloseTo(320);
      expect(v).toBeCloseTo(w);
      expect((v - u) / (z - w)).toBeCloseTo(4);
    } else {
      expect((a.w * a.h) / (b.w * b.h)).toBeCloseTo(4);
      expect(a.x + a.w).toBeLessThanOrEqual(g.x + g.w);
    }
    expect(quality(s).nodeOverlaps).toBe(0);
    expect(renderSvg(s)).not.toMatch(/Infinity|NaN/);
    expect(() => layout(parse(src.replace('value=1', 'value=0')).doc)).toThrow(/positive/);
  });
}

it('scales flow widths consistently and rejects cycles', () => {
  const src = 'type: sankey\na -> b [value=2]\na -> c [value=1]';
  const s = layout(parse(src).doc);
  expect(s.edges[0].band! / s.edges[1].band!).toBeCloseTo(2);
  expect(() => layout(parse(src + '\nb -> a [value=1]').doc)).toThrow(/line 4: b -> a closes a cycle a -> b -> a/);
});

it('splits a Voronoi canvas in half and rejects duplicate sites', () => {
  const src = 'type: voronoi\na: A [x=25,y=50]\nb: B [x=75,y=50]';
  const s = layout(parse(src).doc), a = s.nodes[0];
  expect(Math.max(...a.site!.polygon!.map(p => p[0] + a.x))).toBeCloseTo(s.width / 2);
  expect(() => layout(parse(src.replace('75', '25')).doc)).toThrow(/distinct/);
});

it('density weights affect relative intensity', () => {
  const s = layout(parse('type: density\na: A [x=25,y=50,value=1]\nb: B [x=75,y=50,value=2]').doc);
  expect(s.field![40 * 120 + 30]).toBeLessThan(s.field![40 * 120 + 90]);
});

it('rejects self links in force views', () => {
  expect(() => layout(parse('type: force\na -> a').doc)).toThrow(/self loops/);
});

it('treats type: state like a flowchart, with the same reading aids', () => {
  const states = 'start [initial]\nidle: Idle [round]\nbusy: Busy [round]\ndone [final]\nstart -> idle\nidle -> busy: job\nbusy -> idle: finished\nidle -> done: shutdown';
  const plain = layout(parse(states).doc), typed = layout(parse('type: state\n' + states).doc);
  expect(typed.guide).toEqual(plain.guide);
  expect(renderSvg(typed)).toBe(renderSvg(plain));
});

it('says when most boxes have no role, and stays quiet when they do', () => {
  const hint = (src: string) => readingHints(parse(src).doc, layout(parse(src).doc)).find(h => h.includes('no role'));
  expect(hint('a -> b\nb -> c\nc -> d')).toBe('4 of 4 boxes have no role, so they draw grey. Roles: api, compute, storage, infra, external, error.\n~ a [role=compute]\n~ b [role=compute]\n~ c [role=compute]\n# and 1 more');
  expect(hint('a: A [api]\nb: B [compute]\nc: C [storage]\nd: D\na -> b\nb -> c\nc -> d')).toBeUndefined();
  // decisions, cylinders and notes are not counted: they read without a role
  expect(hint('ok: OK? [diamond]\ndb: DB [cylinder]\nx: X [api]\nok -> db\nok -> x')).toBeUndefined();
});

