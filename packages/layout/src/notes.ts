// Sticky notes on flowcharts: a node with shape `note` and `pin=<node or group id>[,...]` is left out of the
// layered layout and then placed beside its target. Each candidate spot is scored by what it would cover (nodes,
// labels, edge segments, group borders) plus its distance from the target; the note takes the cheapest spot and
// gets a dotted connector. If every nearby spot is taken, the canvas grows.
import type { Node } from '@scribex/core';
import { nodeSize } from './layered.ts';
import type { Scene, SceneEdge, SceneNode } from './types.ts';

type R = { x: number; y: number; w: number; h: number };
const GAP = 28, MARGIN = 32;
const hit = (a: R, b: R, pad = 0) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
const inside = (a: R, b: R) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
function segHits(r: R, x0: number, y0: number, x1: number, y1: number, pad = 6): boolean {
  const lx = Math.min(x0, x1), hx = Math.max(x0, x1), ly = Math.min(y0, y1), hy = Math.max(y0, y1);
  return lx < r.x + r.w + pad && hx > r.x - pad && ly < r.y + r.h + pad && hy > r.y - pad;
}

export function placeNotes(scene: Scene, notes: Node[]): void {
  const byId = new Map<string, R>();
  for (const n of scene.nodes) byId.set(n.id, n);
  for (const g of scene.groups) byId.set(g.id, g);
  const placed: R[] = [];
  for (const note of notes) {
    const sz = nodeSize(note, 200);
    const w = sz.w, h = sz.h;
    const targets = note.style!.pin!.split(',').map(t => byId.get(t.trim())).filter((r): r is R => !!r);
    let tb: R;
    if (targets.length) {
      const x0 = Math.min(...targets.map(t => t.x)), y0 = Math.min(...targets.map(t => t.y));
      tb = { x: x0, y: y0, w: Math.max(...targets.map(t => t.x + t.w)) - x0, h: Math.max(...targets.map(t => t.y + t.h)) - y0 };
    } else tb = { x: scene.width - MARGIN, y: MARGIN, w: 0, h: 0 };
    const cx = tb.x + tb.w / 2, cy = tb.y + tb.h / 2;
    const sides: [string, number, number][] = [];
    for (const dy of [0, -(h / 2 + 12), h / 2 + 12]) sides.push(['right', tb.x + tb.w + GAP, cy - h / 2 + dy]);
    for (const dx of [0, w / 2 + 16, -(w / 2 + 16)]) sides.push(['bottom', cx - w / 2 + dx, tb.y + tb.h + GAP]);
    for (const dx of [0, w / 2 + 16, -(w / 2 + 16)]) sides.push(['top', cx - w / 2 + dx, tb.y - GAP - h]);
    for (const dy of [0, -(h / 2 + 12), h / 2 + 12]) sides.push(['left', tb.x - GAP - w, cy - h / 2 + dy]);
    const want = note.style?.side;
    // the group the target sits in (smallest containing group), so the note may live inside it
    const home = scene.groups.filter(g => targets.length && targets.every(t => inside(t, g))).sort((a, b) => a.w * a.h - b.w * b.h)[0];
    let best: R | undefined, bestScore = Infinity, bestSide = 'right';
    sides.forEach(([side, x, y], order) => {
      const r = { x, y, w, h };
      let score = order * 0.5 + (want && want !== side && want !== 'over' ? 40 : 0);
      for (const n of scene.nodes) if (hit(r, n, 12)) score += 1000;
      for (const p of placed) if (hit(r, p, 12)) score += 1000;
      for (const e of scene.edges) {
        if (e.label && hit(r, e.label, 6)) score += 300;
        for (let i = 0; i + 3 < e.points.length; i += 2) if (segHits(r, e.points[i], e.points[i + 1], e.points[i + 2], e.points[i + 3])) { score += 60; break; }
      }
      for (const g of scene.groups) {
        if (inside(r, g)) { if (g !== home && !(home && inside(home, g))) score += 200; }
        else if (hit(r, g)) score += g === home || (home && inside(home, g)) ? 120 : 160;
      }
      if (score < bestScore) { bestScore = score; best = r; bestSide = side; }
    });
    // nothing nearby is free: put it beyond the drawing, level with the target
    if (bestScore >= 1000) {
      const right = Math.max(...scene.nodes.map(n => n.x + n.w), ...placed.map(p => p.x + p.w), ...scene.groups.map(g => g.x + g.w));
      best = { x: right + GAP, y: Math.max(MARGIN, cy - h / 2), w, h };
      bestSide = 'right';
    }
    const r = best!;
    placed.push(r);
    const sn: SceneNode = { id: note.id, ...r, shape: 'note', lines: sz.lines, ...(sz.sub ? { sub: sz.sub } : {}), style: { ...note.style } };
    scene.nodes.push(sn);
    if (targets.length) scene.edges.push(connector(note.id, note.style!.pin!.split(',')[0].trim(), r, tb, bestSide));
  }
  // grow the canvas to fit
  let minX = Infinity, minY = Infinity, maxX = scene.width - MARGIN, maxY = scene.height - MARGIN;
  for (const r of placed) { minX = Math.min(minX, r.x); minY = Math.min(minY, r.y); maxX = Math.max(maxX, r.x + r.w); maxY = Math.max(maxY, r.y + r.h); }
  const dx = minX < MARGIN ? MARGIN - minX : 0, dy = minY < MARGIN ? MARGIN - minY : 0;
  if (dx || dy) {
    for (const n of scene.nodes) { n.x += dx; n.y += dy; }
    for (const g of scene.groups) { g.x += dx; g.y += dy; }
    for (const e of scene.edges) {
      for (let i = 0; i < e.points.length; i += 2) { e.points[i] += dx; e.points[i + 1] += dy; }
      if (e.label) { e.label.x += dx; e.label.y += dy; }
    }
  }
  scene.width = Math.ceil(maxX + dx + MARGIN);
  scene.height = Math.ceil(maxY + dy + MARGIN);
}

/** Dotted orthogonal connector from the note to the target's nearest side. */
function connector(id: string, target: string, n: R, t: R, side: string): SceneEdge {
  let p: number[];
  const oy0 = Math.max(n.y, t.y), oy1 = Math.min(n.y + n.h, t.y + t.h);
  const ox0 = Math.max(n.x, t.x), ox1 = Math.min(n.x + n.w, t.x + t.w);
  if ((side === 'right' || side === 'left') && oy1 - oy0 > 8) {
    const y = (oy0 + oy1) / 2;
    p = side === 'right' ? [n.x, y, t.x + t.w, y] : [n.x + n.w, y, t.x, y];
  } else if ((side === 'top' || side === 'bottom') && ox1 - ox0 > 8) {
    const x = (ox0 + ox1) / 2;
    p = side === 'bottom' ? [x, n.y, x, t.y + t.h] : [x, n.y + n.h, x, t.y];
  } else if (side === 'right' || side === 'left') {
    const ex = side === 'right' ? n.x : n.x + n.w, tx = Math.min(Math.max(ex, t.x + 12), t.x + t.w - 12);
    const ny = n.y + n.h / 2;
    p = [ex, ny, tx, ny, tx, ny < t.y ? t.y : t.y + t.h];
  } else {
    const ey = side === 'bottom' ? n.y : n.y + n.h, ty = Math.min(Math.max(ey, t.y + 8), t.y + t.h - 8);
    const nx = n.x + n.w / 2;
    p = [nx, ey, nx, ty, nx < t.x ? t.x : t.x + t.w, ty];
  }
  return { id: `pin:${id}`, from: id, to: target, points: p, line: 'dashed', arrow: 'none', style: { pinline: '1' } };
}
