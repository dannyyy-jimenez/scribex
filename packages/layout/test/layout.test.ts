import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { renderSvg } from '@scribex/render-svg';
import { emptyDoc, apply, parse, type Op } from '@scribex/core';
import { displacement, layout, membershipOf, quality, textWidth, wrap } from '@scribex/layout';

const graphArb = fc.record({
  n: fc.integer({ min: 1, max: 40 }),
  edges: fc.array(fc.tuple(fc.nat(), fc.nat(), fc.boolean()), { maxLength: 70 }),
  dir: fc.constantFrom('down', 'right', 'up', 'left' as const),
  groups: fc.boolean(),
}).map(({ n, edges, dir, groups }) => {
  const ops: Op[] = [{ op: 'set_meta', key: 'direction', value: dir }];
  if (groups) ops.push({ op: 'put_group', id: 'g1', parent: 'g0' });
  for (let i = 0; i < n; i++) ops.push({ op: 'put_node', id: `n${i}`, label: i % 3 ? `Node ${i}` : `A longer label for node ${i}`, shape: (['box', 'round', 'diamond', 'circle', 'cylinder'] as const)[i % 5], ...(groups && i % 2 === 0 ? { group: `g${i % 3}` } : {}) });
  for (const [a, b, l] of edges) ops.push({ op: 'put_edge', id: `n${a % n}->n${b % n}`, from: `n${a % n}`, to: `n${b % n}`, ...(l ? { label: 'calls' } : {}) });
  const d = emptyDoc(); apply(d, ops); return d;
});

describe('measure', () => {
  it('uses Geist metrics, close enough to the Helvetica/Arial fallback that labels still fit', () => {
    expect(textWidth('Hello')).toBeCloseTo((713 + 561 + 267 + 267 + 573) * 14 / 1000);
    // Helvetica (= Arial = Liberation Sans) advance widths for the same words, from the Adobe Core-14 AFMs
    const helvetica: Record<string, number> = { 'API Gateway': 5836, 'Postgres': 3946, 'Payment Service': 7558, 'orders, users': 5835 };
    // measured in Geist, fallback text is never wider than its box, and never much narrower
    for (const [word, w] of Object.entries(helvetica)) expect(textWidth(word, 1000) / w).toSatisfy((r: number) => r >= 1 && r < 1.08);
    expect(wrap('the quick brown fox jumps over the lazy dog', 100).length).toBeGreaterThan(1);
  });
});

describe('layout', () => {
  it('keeps a one-line card at its own height beside a card with a description, and snaps near sizes', () => {
    const s = layout(parse('group ui: UI {\n  feed: Feed | renders posts from the timeline endpoint, paginated by cursor\n  like: Like (modified)\n  share: Share\n}\nfeed -> api\nlike -> api\nshare -> api').doc);
    const h = Object.fromEntries(s.nodes.map(n => [n.id, n]));
    expect(h.like.h).toBe(48);
    expect(h.like.h).toBeLessThan(h.feed.h);
    // top-aligned in the row
    expect(h.like.y).toBe(h.feed.y);
  });

  it('puts unconnected nodes after the connected ones in their row, packed at the normal gap', () => {
    const s = layout(parse('group ui: UI {\n  feed: Feed\n  like: Like\n  err: Error message shown\n  share: Share\n}\nfeed -> api\nshare -> api').doc);
    const n = Object.fromEntries(s.nodes.map(v => [v.id, v]));
    const row = ['feed', 'like', 'err', 'share'].map(id => n[id]).sort((a, b) => a.x - b.x).map(v => v.id);
    expect(row.slice(2).sort()).toEqual(['err', 'like']);
    const [, , a, b] = row.map(id => n[id]);
    expect(b.x - (a.x + a.w)).toBe(48);
    const g = s.groups[0];
    expect(g.x + g.w - (b.x + b.w)).toBeLessThanOrEqual(24);
  });

  it('never overlaps nodes, edges never pass through nodes, deterministic', () => {
    fc.assert(fc.property(graphArb, doc => {
      for (const placement of ['blocks', 'qp'] as const) {
        const s = layout(doc, { placement });
        const q = quality(s, membershipOf(doc));
        expect(q.nodeOverlaps).toBe(0);
        expect(q.groupViolations).toBe(0);
        expect(q.edgeThroughNode).toBe(0);
        expect(JSON.stringify({ ...layout(doc, { placement }), stats: 0 })).toBe(JSON.stringify({ ...s, stats: 0 }));
        for (const e of s.edges) expect(e.points.every(Number.isFinite)).toBe(true);
      }
    }), { numRuns: 300 });
  }, 60_000);

  it('keeps two groups with the same mean position on the same sides on every row', () => {
    // found by the property above: g0 and g2 tied, so each row kept its own order and their boxes overlapped
    const node = (id: string, label: string, shape: string, group?: string) => [id, { id, label, shape, ...(group ? { group } : {}) }] as const;
    const edge = (from: string, to: string) => [`${from}->${to}`, { id: `${from}->${to}`, from, to, line: 'solid', arrow: 'end' }] as const;
    const doc = {
      meta: { direction: 'down' },
      nodes: new Map([node('n0', 'A longer label for node 0', 'box', 'g0'), node('n1', 'Node 1', 'round'), node('n2', 'Node 2', 'diamond', 'g2'),
        node('n3', 'A longer label for node 3', 'circle'), node('n4', 'Node 4', 'cylinder', 'g1'), node('n5', 'Node 5', 'box'),
        node('n6', 'A longer label for node 6', 'round', 'g0'), node('n7', 'Node 7', 'diamond'), node('n8', 'Node 8', 'circle', 'g2'),
        node('n9', 'A longer label for node 9', 'cylinder'), node('n10', 'Node 10', 'box', 'g1')]),
      edges: new Map([edge('n3', 'n0'), edge('n5', 'n2'), edge('n3', 'n6'), edge('n2', 'n1'), edge('n3', 'n5')]),
      groups: new Map([['g0', { id: 'g0', label: 'g0' }], ['g1', { id: 'g1', label: 'g1', parent: 'g0' }], ['g2', { id: 'g2', label: 'g2' }]]),
    } as unknown as Parameters<typeof layout>[0];
    for (const placement of ['blocks', 'qp'] as const) {
      const q = quality(layout(doc, { placement }), membershipOf(doc));
      expect([q.nodeOverlaps, q.groupViolations, q.edgeThroughNode]).toEqual([0, 0, 0]);
    }
  });

  it('edges are orthogonal', () => {
    const s = layout(parse('a -> b, c, d\nb -> e\nc -> e\nd -> a').doc);
    for (const e of s.edges) for (let i = 0; i + 3 < e.points.length; i += 2) {
      const horizontal = Math.abs(e.points[i + 1] - e.points[i + 3]) < 0.01;
      const vertical = Math.abs(e.points[i] - e.points[i + 2]) < 0.01;
      expect(horizontal || vertical).toBe(true);
    }
  });

  it('stays stable when a node is added (prev scene)', () => {
    const src = 'web -> api\napi -> auth, orders, catalog\norders -> db\ncatalog -> db\nauth -> cache\n';
    const a = layout(parse(src).doc);
    const b = layout(parse(src + 'orders -> queue\n').doc, { prev: a });
    expect(displacement(a, b)).toBeLessThan(60);
  });
});

describe('network simplex', () => {
  it('finds the minimum total edge length (brute force on small DAGs)', async () => {
    const { networkSimplex } = await import('../src/nsimplex.ts');
    fc.assert(fc.property(fc.integer({ min: 2, max: 6 }), fc.array(fc.tuple(fc.nat(), fc.nat()), { minLength: 1, maxLength: 9 }), (n, pairs) => {
      const es = pairs.map(([a, b]) => [a % n, b % n]).filter(([a, b]) => a !== b).map(([a, b]) => (a < b ? [a, b] : [b, a]));
      if (!es.length) return;
      const src = Int32Array.from(es.map(e => e[0])), dst = Int32Array.from(es.map(e => e[1]));
      const rank = new Int32Array(n);
      for (let v = 0; v < n; v++) for (let e = 0; e < es.length; e++) if (dst[e] === v) rank[v] = Math.max(rank[v], rank[src[e]] + 1);
      networkSimplex(n, src, dst, new Int32Array(es.length).fill(1), new Float64Array(es.length).fill(1), rank);
      const len = (r: ArrayLike<number>) => es.reduce((s, [a, b]) => s + r[b] - r[a], 0);
      for (const [a, b] of es) expect(rank[b] - rank[a]).toBeGreaterThanOrEqual(1);
      // brute force: every assignment of ranks 0..n-1
      let best = Infinity;
      const r = new Int32Array(n);
      const rec = (i: number) => {
        if (i === n) { if (es.every(([a, b]) => r[b] - r[a] >= 1)) best = Math.min(best, len(r)); return; }
        for (let k = 0; k < n; k++) { r[i] = k; rec(i + 1); }
      };
      rec(0);
      expect(len(rank)).toBe(best);
    }), { numRuns: 300 });
  });
});

describe('sequence and state diagrams', () => {
  it('lays out messages as ordered rows between participant columns', () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 6 }), fc.array(fc.tuple(fc.nat(), fc.nat(), fc.boolean()), { maxLength: 20 }), (n, msgs) => {
      let src = 'type: sequence\n';
      for (let i = 0; i < n; i++) src += `p${i}: Participant ${i}\n`;
      for (const [a, b, l] of msgs) src += `p${a % n} ${l ? '->' : '-.->'} p${b % n}${l ? ': message text' : ''}\n`;
      const s = layout(parse(src).doc);
      const nodes = s.nodes.filter(nd => !nd.style?.activation);
      for (let i = 1; i < nodes.length; i++) expect(nodes[i].x).toBeGreaterThanOrEqual(nodes[i - 1].x + nodes[i - 1].w);
      const rows = s.edges.filter(e => !e.style?.lifeline);
      expect(rows.length).toBe(msgs.length);
      for (const bar of s.nodes.filter(nd => nd.style?.activation)) expect(bar.h).toBeGreaterThan(0);
      for (let i = 1; i < rows.length; i++) expect(rows[i].points[1]).toBeGreaterThan(rows[i - 1].points[rows[i - 1].points.length - 1]);
      for (const e of rows) if (e.label) {
        // labels never overlap a header and stay inside the canvas
        for (const nd of nodes) expect(e.label.y >= nd.y + nd.h || e.label.x >= nd.x + nd.w || e.label.x + e.label.w <= nd.x).toBe(true);
        expect(e.label.x + e.label.w).toBeLessThanOrEqual(s.width);
      }
      expect(quality(s).crossings).toBe(0);
    }), { numRuns: 100 });
  });
  it('sizes initial and final states as small dots', () => {
    const s = layout(parse('a [initial]\nb: Busy [round]\nc [final]\na -> b -> c\n').doc);
    expect(s.nodes.find(n => n.id === 'a')!.w).toBe(24);
    expect(s.nodes.find(n => n.id === 'c')!.shape).toBe('final');
  });
});

const isOverlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('notes, frames, highlight and focus', () => {
  const seq = [
    'type: sequence', 'web: Web', 'api: API', 'db: DB',
    'web -> api: login', 'note over web, api: expires in 5 min',
    'alt ok: valid {', '  api -> db: write', '  db -.-> api: done', '  api -.-> web: cookie [highlight]',
    '} else bad: invalid {', '  api -.-> web: 401 [error]', '}',
  ].join('\n');

  it('boxes frames around their messages and reopens activations in each branch', () => {
    const s = layout(parse(seq).doc);
    const alt = s.groups.find(g => g.id === 'ok')!, els = s.groups.find(g => g.id === 'bad')!;
    const msg = (id: string) => s.edges.find(e => e.label?.lines.join(' ') === id)!;
    for (const m of ['write', 'cookie']) { const y = msg(m).points[1]; expect(y).toBeGreaterThan(alt.y); expect(y).toBeLessThan(els.y); }
    expect(msg('401').points[1]).toBeGreaterThan(els.y);
    expect(msg('401').points[1]).toBeLessThan(alt.y + alt.h);
    // the API's bar is open in both branches: two separate bars, and the 401 starts from a bar edge
    const apiBars = s.nodes.filter(n => n.style?.activation && n.id.startsWith('act:api'));
    expect(apiBars.length).toBe(2);
    const y401 = msg('401').points[1];
    expect(apiBars.some(b => b.y <= y401 && b.y + b.h >= y401)).toBe(true);
    expect(quality(s).crossings).toBe(0);
  });

  it('places a sequence note between its rows and spanning its participants', () => {
    const s = layout(parse(seq).doc);
    const note = s.nodes.find(n => n.shape === 'note')!;
    const web = s.nodes.find(n => n.id === 'web')!, api = s.nodes.find(n => n.id === 'api')!;
    expect(note.x).toBeLessThan(web.x + web.w / 2);
    expect(note.x + note.w).toBeGreaterThan(api.x + api.w / 2);
    const login = s.edges.find(e => e.label?.lines[0] === 'login')!;
    expect(note.y).toBeGreaterThan(login.points[1]);
  });

  it('pins flowchart notes next to their target without overlapping anything', () => {
    fc.assert(fc.property(fc.integer({ min: 2, max: 12 }), fc.array(fc.tuple(fc.nat(), fc.nat()), { maxLength: 16 }), fc.array(fc.nat(), { minLength: 1, maxLength: 3 }), (n, es, pins) => {
      let src = '';
      for (let i = 0; i < n; i++) src += `n${i}: Service ${i} | does things\n`;
      for (const [a, b] of es) if (a % n !== b % n) src += `n${a % n} -> n${b % n}\n`;
      pins.forEach((p, k) => { src += `note k${k} on n${p % n}: remember this detail ${k}\n`; });
      const s = layout(parse(src).doc);
      const notes = s.nodes.filter(nd => nd.shape === 'note');
      expect(notes.length).toBe(pins.length);
      for (const nt of notes) {
        for (const o of s.nodes) if (o !== nt) expect(isOverlap(nt, o)).toBe(false);
        expect(nt.x).toBeGreaterThanOrEqual(0);
        expect(nt.x + nt.w).toBeLessThanOrEqual(s.width);
        expect(s.edges.some(e => e.id === `pin:${nt.id}`)).toBe(true);
      }
    }), { numRuns: 60 });
  });

  // what a placed note covers: boxes, arrows, arrow labels, group borders and group titles
  const noteCovers = (s: ReturnType<typeof layout>) => {
    const hitR = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }, p = 0) =>
      a.x < b.x + b.w + p && b.x < a.x + a.w + p && a.y < b.y + b.h + p && b.y < a.y + a.h + p;
    const within = (a: typeof s.nodes[0], b: typeof s.groups[0]) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
    const out: string[] = [];
    for (const n of s.nodes.filter(n => n.shape === 'note')) {
      for (const m of s.nodes) if (m !== n && hitR(n, m)) out.push(`${n.id} covers ${m.id}`);
      for (const e of s.edges) {
        if (e.style?.pinline) continue;
        if (e.label && hitR(n, e.label)) out.push(`${n.id} covers the label of ${e.id}`);
        for (let i = 0; i + 3 < e.points.length; i += 2) {
          const [x0, y0, x1, y1] = e.points.slice(i, i + 4);
          if (hitR(n, { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) }, 2)) { out.push(`${n.id} covers ${e.id}`); break; }
        }
      }
      for (const g of s.groups) {
        if (!within(n, g) && hitR(n, g)) out.push(`${n.id} crosses the border of ${g.id}`);
        if (hitR(n, { x: g.x, y: g.y, w: g.w, h: 26 })) out.push(`${n.id} covers the title of ${g.id}`);
      }
    }
    return out;
  };

  it('never puts a note on a box, an arrow, an arrow label, a group border or a group title', () => {
    fc.assert(fc.property(
      fc.integer({ min: 2, max: 10 }), fc.constantFrom('right', 'down'),
      fc.array(fc.tuple(fc.nat(), fc.nat(), fc.boolean()), { maxLength: 14 }), fc.array(fc.nat(), { maxLength: 10 }),
      fc.array(fc.tuple(fc.nat(), fc.integer({ min: 0, max: 3 })), { minLength: 1, maxLength: 3 }),
      (n, dir, es, groupOf, pins) => {
        let src = `direction: ${dir}\n`;
        const members = new Map<number, number[]>();
        for (let i = 0; i < n; i++) {
          const g = (groupOf[i] ?? 0) % 3;
          if (g) members.set(g, [...(members.get(g) ?? []), i]); else src += `n${i}: Step ${i}\n`;
        }
        for (const [g, ids] of members) src += `group g${g}: Lane ${g} {\n${ids.map(i => `  n${i}: Step ${i}\n`).join('')}}\n`;
        for (const [a, b, label] of es) if (a % n !== b % n) src += `n${a % n} -> n${b % n}${label ? ': because' : ''}\n`;
        pins.forEach(([p, len], k) => { src += `note k${k} on n${p % n}: ${'remember this detail '.repeat(len + 1)}${k}\n`; });
        const s = layout(parse(src).doc);
        expect(s.nodes.filter(nd => nd.shape === 'note')).toHaveLength(pins.length);
        expect(noteCovers(s)).toEqual([]);
        // making room for notes never makes boxes or groups overlap
        const q = quality({ ...s, nodes: s.nodes.filter(nd => nd.shape !== 'note'), edges: s.edges.filter(e => !e.style?.pinline) }, membershipOf(parse(src).doc));
        expect([q.nodeOverlaps, q.groupViolations]).toEqual([0, 0]);
      }), { numRuns: 150 });
  }, 60_000);

  it('places the slice-flow notes inside their lane and beside the legend, covering nothing', () => {
    const lanes = 'group like: Like {\n' + [1, 2, 3, 4, 5, 6].map(i => `  l${i}: CP${i} · step ${i}\n`).join('') + [1, 2, 3, 4, 5].map(i => `  l${i} -> l${i + 1}\n`).join('') + '}\n' +
      'group legend: Legend {\n  k1: Client [api]\n  k2: Server [compute]\n  k3: Store [data]\n}\n';
    for (const dir of ['right', 'down']) {
      const s = layout(parse(`direction: ${dir}\n${lanes}note on l3: CP1 to CP6 run in one transaction per like, retried on conflict\nnote on k1: Client steps run in the app`).doc);
      expect(noteCovers(s)).toEqual([]);
      const [cp, sw] = s.nodes.filter(n => n.shape === 'note');
      const like = s.groups.find(g => g.id === 'like')!, legend = s.groups.find(g => g.id === 'legend')!;
      expect(cp.x >= like.x && cp.x + cp.w <= like.x + like.w && cp.y >= like.y && cp.y + cp.h <= like.y + like.h).toBe(true);
      // the legend note sits right next to its swatch
      const k1 = s.nodes.find(n => n.id === 'k1')!;
      const gapX = Math.max(0, k1.x - (sw.x + sw.w), sw.x - (k1.x + k1.w)), gapY = Math.max(0, k1.y - (sw.y + sw.h), sw.y - (k1.y + k1.h));
      expect(Math.max(gapX, gapY)).toBeLessThanOrEqual(32);
      expect(legend.w).toBeGreaterThan(0);
    }
  });

  it('carries highlight and focus into the scene', () => {
    const s = layout(parse('focus: b\ngroup g: G [highlight] {\n  a: A\n}\nb: B [highlight]\na -> b [highlight]\n').doc);
    expect(s.focus).toEqual(['b']);
    expect(s.nodes.find(n => n.id === 'b')!.style?.highlight).toBe('true');
    expect(s.edges.find(e => e.id === 'a->b')!.style?.highlight).toBe('true');
    expect(s.groups.find(g => g.id === 'g')!.style?.highlight).toBe('true');
  });
});

it('keeps a message label off the lifeline of a participant the message skips', () => {
  const scene = layout(parse('type: sequence\na: Browser\nb: Upload API\nc: File store\na -> b: Request URL\na -> c: Upload bytes').doc);
  const mid = scene.nodes.find(n => n.id === 'b')!, skip = scene.edges.find(e => e.label?.lines[0] === 'Upload bytes')!;
  const x = mid.x + mid.w / 2, l = skip.label!;
  expect(x < l.x || x > l.x + l.w).toBe(true);
});

it('draws pinned notes quieter than components, with the metrics layout measured', async () => {
  const { NOTE: drawn, renderSvg } = await import('@scribex/render-svg');
  const { NOTE: measured } = await import('../src/measure.ts');
  expect(drawn).toEqual(measured);
  const scene = layout(parse('a: API\nb: DB\na -> b\nnote on a: 600 req/min per key; 429 above').doc);
  const note = scene.nodes.find(n => n.shape === 'note')!, api = scene.nodes.find(n => n.id === 'a')!;
  const gap = Math.min(Math.abs(note.x - (api.x + api.w)), Math.abs(api.x - (note.x + note.w)), Math.abs(note.y - (api.y + api.h)), Math.abs(api.y - (note.y + note.h)));
  expect(gap).toBeLessThanOrEqual(16);
  expect(note.h).toBeLessThan(api.h);
  const svg = renderSvg(scene);
  expect(svg).toContain('class="sta sn"');
  expect(svg).not.toContain('stroke-dasharray:2 3');
});

it('draws unchanged code grey and dashed, and says so in the key', async () => {
  const { renderSvg } = await import('@scribex/render-svg');
  const scene = layout(parse('type: sequence\na: App\nb: Store [storage]\na -> b: read [file=src/b.ts, change=existing]\nb -.-> a: rows [file=src/b.ts, change=existing]\na -> a: show [file=src/a.ts, change=new]').doc);
  const b = scene.nodes.find(n => n.id === 'b')!, a = scene.nodes.find(n => n.id === 'a')!;
  expect([b.style?.role, b.style?.dashed]).toEqual(['external', 'true']);
  expect(a.style?.dashed).toBeUndefined();
  const svg = renderSvg(scene);
  expect(svg).toContain('Grey dashed box = unchanged');
  expect(svg).toContain('class="ct-s ct-x"');
});

describe('flowchart exits and unconnected groups', () => {
  const slice = readFileSync(new URL('./fixtures/slice-flow.dgm', import.meta.url), 'utf8');
  const exits = [['d2', 'e1'], ['d3', 'e2'], ['d4', 'e3'], ['d5', 'e4'], ['d6', 'e5']];

  it('draws a legend as a row of small chips, and only a legend', () => {
    for (const dir of ['right', 'down'] as const) {
      const s = layout(parse(slice.replace('title: Slice flow: like and dislike', `title: Slice flow: like and dislike\ndirection: ${dir}`)).doc);
      const at = (id: string) => s.nodes.find(n => n.id === id)!;
      const keys = ['kn', 'km', 'ke', 'kx'].map(at);
      for (const k of keys) { expect(k.h, `${dir} ${k.id}`).toBeLessThanOrEqual(32); expect(k.y).toBe(keys[0].y); }
      for (let i = 1; i < keys.length; i++) expect(keys[i].x - (keys[i - 1].x + keys[i - 1].w)).toBeLessThanOrEqual(24);
      expect(at('l0').h).toBeGreaterThanOrEqual(44); // steps keep their size
    }
    // the same group under another name, or with an arrow into it, is drawn as ordinary steps
    for (const src of [slice.replace('group legend: Legend', 'group palette: Palette'), slice + '\nl2 -> kn\n']) {
      const s = layout(parse(src).doc);
      expect(s.nodes.find(n => n.id === 'kn')!.h).toBeGreaterThanOrEqual(44);
    }
  });

  it('draws legend keys as swatches carrying the change marks', () => {
    const s = layout(parse(slice.replace('title: Slice flow: like and dislike', 'title: Slice flow: like and dislike\ndirection: right')).doc);
    const key = (id: string) => s.nodes.find(n => n.id === id)!.style?.key;
    expect(['kn', 'km', 'ke', 'kx'].map(key)).toEqual(['added', 'changed', 'plain', 'removed']);
    const svg = renderSvg(s);
    expect(svg).toContain('class="kg r-compute" d="M3.5');
    expect(svg).toContain('class="kd r-infra"');
    expect(svg).toMatch(/<text class="cp" x="22"[^>]*>Existing<\/text>/);
    // a step outside the legend is never drawn as a key
    expect(s.nodes.find(n => n.id === 'l0')!.style?.key).toBeUndefined();
  });

  it('hangs each exit straight off its step: under it across, beside it down', () => {
    for (const dir of ['right', 'down'] as const) {
      const doc = parse(slice.replace('title: Slice flow: like and dislike', `title: Slice flow: like and dislike\ndirection: ${dir}`)).doc;
      const s = layout(doc);
      const at = (id: string) => s.nodes.find(n => n.id === id)!;
      for (const [from, to] of exits) {
        const d = at(from), x = at(to), e = s.edges.find(ed => ed.from === from && ed.to === to)!;
        expect(e.points, `${dir} ${from} -> ${to}`).toHaveLength(4); // one straight segment
        if (dir === 'right') { expect(Math.abs(x.x + x.w / 2 - (d.x + d.w / 2))).toBeLessThan(1); expect(x.y).toBeGreaterThan(d.y + d.h); }
        else { expect(Math.abs(x.y + x.h / 2 - (d.y + d.h / 2))).toBeLessThan(1); expect(x.x).toBeGreaterThan(d.x + d.w); }
      }
      const q = quality(s, membershipOf(doc));
      expect([q.nodeOverlaps, q.groupViolations, q.edgeThroughNode]).toEqual([0, 0, 0]);
    }
  });

  it('draws scenarios as swimlanes under a legend strip', () => {
    for (const dir of ['right', 'down'] as const) {
      const doc = parse(slice.replace('title: Slice flow: like and dislike', `title: Slice flow: like and dislike\ndirection: ${dir}`)).doc;
      const s = layout(doc);
      const g = (id: string) => s.groups.find(x => x.id === id)!;
      const keys = ['kn', 'km', 'ke', 'kx'].map(id => s.nodes.find(n => n.id === id)!);
      expect(new Set(keys.map(k => k.y)).size).toBe(1);
      // the legend is a borderless strip above the lanes, starting where they start
      expect(g('legend').style?.legend).toBe('true');
      expect(g('legend').x).toBe(g('like').x);
      expect(g('legend').y + g('legend').h).toBeLessThan(Math.min(g('like').y, g('dislike').y));
      // lanes start on one line and run the same length
      if (dir === 'right') {
        expect(g('like').x).toBe(g('dislike').x);
        expect(g('like').w).toBe(g('dislike').w);
        expect(g('dislike').y).toBeGreaterThan(g('like').y + g('like').h);
      } else {
        expect(g('like').y).toBe(g('dislike').y);
        expect(g('like').h).toBe(g('dislike').h);
        expect(g('dislike').x).toBeGreaterThan(g('like').x + g('like').w);
      }
      const q = quality(s, membershipOf(doc));
      expect([q.nodeOverlaps, q.groupViolations, q.edgeThroughNode]).toEqual([0, 0, 0]);
    }
  });

  it('leaves the stores of an architecture where the layers put them', () => {
    const s = layout(parse('api: API\ndb: Postgres [cylinder]\ncache: Redis [cylinder]\napi -> db: write\napi -> cache: read').doc);
    const api = s.nodes.find(n => n.id === 'api')!;
    for (const id of ['db', 'cache']) expect(s.nodes.find(n => n.id === id)!.y).toBeGreaterThan(api.y + api.h);
  });

  it('never makes boxes, groups or arrows collide when it hangs exits or packs groups', () => {
    fc.assert(fc.property(
      fc.integer({ min: 3, max: 9 }), fc.constantFrom('right', 'down'), fc.array(fc.nat(), { maxLength: 9 }),
      fc.array(fc.tuple(fc.nat(), fc.boolean()), { minLength: 1, maxLength: 6 }), fc.nat(),
      (n, dir, groupOf, exitsAt, legend) => {
        let src = `direction: ${dir}\n`;
        const lanes = new Map<number, string[]>();
        const line = (i: number) => `n${i}: Step ${i}${exitsAt.some(([a]) => a % n === i) ? ' [diamond]' : ''}`;
        for (let i = 0; i < n; i++) { const g = (groupOf[i] ?? 0) % 2; lanes.set(g, [...(lanes.get(g) ?? []), line(i)]); }
        src += `group main: Main {\n${(lanes.get(0) ?? []).map(l => '  ' + l + '\n').join('')}}\n`;
        src += (lanes.get(1) ?? []).join('\n') + '\n';
        for (let i = 0; i + 1 < n; i++) src += `n${i} -> n${i + 1}: next\n`;
        exitsAt.forEach(([a, err], k) => { src += `x${k}: Exit ${k}${err ? ' [error]' : ''}\nn${a % n} -> x${k}: no\n`; });
        if (legend % 2) src += 'group key: Key {\n  k1: One [compute]\n  k2: Two [error]\n}\n';
        const doc = parse(src).doc;
        const q = quality(layout(doc), membershipOf(doc));
        expect([q.nodeOverlaps, q.groupViolations, q.edgeThroughNode]).toEqual([0, 0, 0]);
      }), { numRuns: 200 });
  }, 60_000);
});
