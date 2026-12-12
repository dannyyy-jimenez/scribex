import { quality } from './quality.ts';
import type { Doc, Edge } from '@scribex/core';
import type { Scene, SceneNode } from './types.ts';
import { textWidth } from './measure.ts';

// One global pixels-per-unit ratio. Extra space between bars gives even small
// flows a full caption, without changing the width of their ribbons.
export function sankey(doc: Doc, s: Scene) {
  const bars = new Map([...doc.nodes].map(([id, n]) => [id, {
    id, label: n.label, style: n.style, rank: 0, pending: 0, outgoing: [] as Edge[],
    input: 0, output: 0, x: 0, y: 0, inY: 0, outY: 0,
  }]));
  for (const e of doc.edges.values()) {
    const v = Number(e.style?.value);
    if (e.arrow !== 'end' || !Number.isFinite(v) || v <= 0) throw Error('Sankey needs directed links with positive values');
    const a = bars.get(e.from)!, b = bars.get(e.to)!;
    a.output += v; b.input += v; b.pending++; a.outgoing.push(e);
  }
  const queue = [...bars.values()].filter(n => !n.pending);
  for (const a of queue) for (const e of a.outgoing) {
    const b = bars.get(e.to)!;
    b.rank = Math.max(b.rank, a.rank + 1);
    if (!--b.pending) queue.push(b);
  }
  if (queue.length !== bars.size) throw Error('Sankey requires an acyclic graph');
  const columns: typeof queue[] = [];
  const amount = (n: typeof queue[number]) => Math.max(n.input, n.output);
  let step = 254, peak = 0, count = 0;
  for (const a of bars.values()) {
    if (!amount(a)) throw Error('Connect every Sankey node');
    (columns[a.rank] ??= []).push(a);
    step = Math.max(step, textWidth(a.label + '  ' + amount(a), 14, true) + 36);
  }
  for (const col of columns) {
    peak = Math.max(peak, col.reduce((sum, n) => sum + amount(n), 0));
    count = Math.max(count, col.length);
  }
  if (!Number.isFinite(peak)) throw Error('Total flow exceeds numeric range');
  const height = (v: number) => v / peak * 264;
  s.direction = 'right';
  s.width = Math.ceil(columns.length * step + 32);
  s.height = 296 + 56 * count;
  for (const col of columns) {
    let y = (s.height - col.reduce((sum, n) => sum + height(amount(n)) + 56, 0)) / 2;
    for (const a of col) {
      const h = height(amount(a));
      a.x = 16 + a.rank * step + step / 2; a.y = a.inY = a.outY = y + 36;
      s.nodes.push({ id: a.id, x: a.x - 9, y: a.y, w: 18, h, lines: [a.label + '  ' + amount(a)],
        style: a.style, shape: 'box', bar: true });
      y += h + 56;
    }
  }
  for (const col of columns) for (const a of col) {
    a.outgoing.sort((e, f) => bars.get(e.to)!.y - bars.get(f.to)!.y);
    for (const e of a.outgoing) {
      const b = bars.get(e.to)!, v = Number(e.style!.value), w = height(v);
      s.edges.push({ ...e, style: e.style?.role ? e.style : a.style, label: undefined, band: w,
        description: a.label + ' → ' + b.label + ' · ' + (e.label ? e.label + ' · ' : '') + v,
        points: [a.x + 9, a.outY + w / 2, b.x - 9, b.inY + w / 2] });
      a.outY += w; b.inY += w;
    }
  }
}

// Fixed tick count and deterministic initial positions. Pairwise repulsion is
// intended for small networks. Finish with a collision-free vertical sweep.
export function force(doc: Doc, s: Scene, prev?: Scene) {
  if (doc.nodes.size > 400) throw Error('Use force on a neighborhood of at most 400 nodes');
  let best = Infinity;
  for (const step of [2.399963, 1.4, 3.61, 0.82, 1.927, 4.6]) {
    const candidate = { ...s, nodes: [], edges: [] };
    simulate(doc, candidate, step, prev);
    const q = quality(candidate);
    const penalty = 10 * (q.nodeOverlaps + q.labelOverlaps + q.edgeThroughNode) + q.crossings;
    if (penalty < best) { best = penalty; Object.assign(s, candidate); }
    if (!best || prev || doc.nodes.size > 60) break;
  }
}

function simulate(doc: Doc, s: Scene, step: number, prev?: Scene) {
  const old = new Map(prev?.nodes.map(n => [n.id, n]));
  const items = [...doc.nodes.values()].map((n, i) => {
    const p = old.get(n.id), a = i * step, r = Math.sqrt(i) * 72;
    return { id: n.id, label: n.label, style: n.style, r: Math.max(32, textWidth(n.label, 14, true) / 2 + 12),
      x: p ? p.x + p.w / 2 - prev!.width / 2 : r * Math.cos(a),
      y: p ? p.y + p.h / 2 - prev!.height / 2 : r * Math.sin(a), dx: 0, dy: 0 };
  });
  const index = new Map(items.map(a => [a.id, a]));
  const links = [...doc.edges.values()].map(e => {
    if (e.from === e.to) throw Error('Use a flowchart for self loops');
    return { e, a: index.get(e.from)!, b: index.get(e.to)! };
  });
  function move(a: typeof items[number], b: typeof a, spring: boolean) {
    const x = b.x - a.x, y = b.y - a.y, d = Math.hypot(x, y) || 1;
    const gap = d - a.r - b.r;
    const f = (spring ? (gap - 56) * 0.08 : Math.min(0, gap - 24) * 0.32 - 2000 / d ** 1.6) / d;
    a.dx += f * x; b.dx -= f * x; a.dy += f * y; b.dy -= f * y;
  }
  for (let tick = 0; tick < 96; tick++) {
    for (let i = 0; i < items.length; i++)
      for (let j = 0; j < i; j++) move(items[i], items[j], false);
    for (const { a, b } of links) move(a, b, true);
    for (const a of items) {
      const t = (96 - tick) / 96;
      a.x += (a.dx - a.x * 0.008) * t; a.y += (a.dy - a.y * 0.008) * t;
      a.dx = a.dy = 0;
    }
  }
  const placed: typeof items = [];
  let left = Infinity, top = Infinity;
  for (const a of items.sort((a, b) => a.y - b.y)) {
    for (const b of placed) {
      const gap = a.r + b.r + 12;
      if (Math.abs(a.x - b.x) < gap) a.y = Math.max(a.y, b.y + Math.sqrt(gap ** 2 - (a.x - b.x) ** 2));
    }
    placed.push(a);
    left = Math.min(left, a.x - a.r); top = Math.min(top, a.y - a.r);
  }
  for (const a of items) {
    a.x += 32 - left; a.y += 32 - top;
    const node: SceneNode = { id: a.id, x: a.x - a.r, y: a.y - a.r, w: 2 * a.r, h: 2 * a.r,
      lines: [a.label], style: a.style, shape: 'circle' };
    s.nodes.push(node);
    s.width = Math.max(s.width, Math.ceil(a.x + a.r + 32));
    s.height = Math.max(s.height, Math.ceil(a.y + a.r + 32));
  }
  for (const { a, b, e } of links) {
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    const x = (b.x - a.x) / d, y = (b.y - a.y) / d;
    const points = [a.x + x * a.r, a.y + y * a.r, b.x - x * b.r, b.y - y * b.r];
    const w = textWidth(e.label ?? '', 11) + 10;
    const label = e.label ? { lines: [e.label], x: (points[0] + points[2] - w) / 2,
      y: (points[1] + points[3]) / 2 - 9, w, h: 18 } : undefined;
    s.edges.push({ ...e, points, label });
  }
}
