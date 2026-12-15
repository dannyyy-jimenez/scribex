// Sticky notes on flowcharts: a node with shape `note` and `pin=<node or group id>[,...]` is left out of the
// layered layout and then placed beside its target, with a hairline connector. A note never covers a box, an
// arrow, an arrow label, a group border or a group title. It takes the nearest clear spot beside its target; when
// there is none, it opens a gap across the whole drawing next to the target and sits in it. Everything past the gap
// shifts and the groups the gap crosses stretch, so rows and columns stay aligned and nothing new overlaps.
import type { Node } from '@scribex/core';
import { noteSize } from './layered.ts';
import type { Scene, SceneEdge, SceneGroup, SceneNode } from './types.ts';

type R = { x: number; y: number; w: number; h: number };
type Side = 'right' | 'bottom' | 'top' | 'left';
const GAP = 16, MARGIN = 32, CLEAR = 8, TITLE = 28, HARD = 1000;
const hit = (a: R, b: R, pad = 0) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
const inside = (a: R, b: R) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
const grow = (r: R, d: number): R => ({ x: r.x - d, y: r.y - d, w: r.w + 2 * d, h: r.h + 2 * d });
function segHits(r: R, x0: number, y0: number, x1: number, y1: number, pad = 6): boolean {
  const lx = Math.min(x0, x1), hx = Math.max(x0, x1), ly = Math.min(y0, y1), hy = Math.max(y0, y1);
  return lx < r.x + r.w + pad && hx > r.x - pad && ly < r.y + r.h + pad && hy > r.y - pad;
}

/** What a note at r would cover: HARD or more for anything it must not cover, otherwise a small preference cost. */
function covers(scene: Scene, r: R, home: SceneGroup | undefined): number {
  let score = 0;
  for (const n of scene.nodes) if (hit(r, n, 12)) return HARD;
  for (const e of scene.edges) {
    if (e.label && hit(r, e.label, 6)) return HARD;
    for (let i = 0; i + 3 < e.points.length; i += 2) if (segHits(r, e.points[i], e.points[i + 1], e.points[i + 2], e.points[i + 3])) return HARD;
  }
  const rr = grow(r, CLEAR);
  for (const g of scene.groups) {
    if (inside(rr, g)) {
      const mine = home && (g === home || inside(home, g));
      if (!mine) return HARD; // inside a group its target is not in
      if (g.label && hit(rr, { x: g.x, y: g.y, w: g.w, h: TITLE })) return HARD;
    } else if (hit(rr, g)) return HARD; // across a border
  }
  if (home && !inside(rr, home)) score += 40; // outside its own group: allowed, but inside reads better
  return score;
}

/** Open a gap of `size` across the drawing at `cut` (a y for 'y', an x for 'x'): what lies past it moves on. */
function openGap(scene: Scene, axis: 'x' | 'y', cut: number, size: number): void {
  const len = axis === 'y' ? 'h' : 'w';
  // a legend strip is a caption above the drawing: a gap neither splits its row of keys nor stretches it
  const strips = scene.groups.filter(g => g.style?.legend);
  const inStrip = (n: R) => strips.some(g => inside(n, g));
  for (const n of scene.nodes) if (n[axis] > cut && !inStrip(n)) n[axis] += size;
  for (const g of scene.groups) {
    if (g.style?.legend) continue;
    if (g[axis] > cut) g[axis] += size;
    else if (g[axis] + g[len] > cut) g[len] += size;
  }
  const off = axis === 'x' ? 0 : 1;
  for (const e of scene.edges) {
    for (let i = off; i < e.points.length; i += 2) if (e.points[i] > cut) e.points[i] += size;
    if (e.label && e.label[axis] + e.label[len] / 2 > cut) e.label[axis] += size;
  }
}

/** A line at `at` (moving away from the target in `dir`) that no box straddles, so opening a gap there moves boxes whole. */
function freeCut(scene: Scene, axis: 'x' | 'y', at: number, dir: number): number {
  const len = axis === 'y' ? 'h' : 'w';
  for (let k = 0; k < 200; k++) {
    const across = scene.nodes.filter(n => n[axis] < at && n[axis] + n[len] > at);
    if (!across.length) return at;
    at = dir < 0 ? Math.min(...across.map(n => n[axis])) - 1 : Math.max(...across.map(n => n[axis] + n[len])) + 1;
  }
  return at;
}

export function placeNotes(scene: Scene, notes: Node[], direction = 'down'): void {
  const byId = (id: string): R | undefined => scene.nodes.find(n => n.id === id) ?? scene.groups.find(g => g.id === id);
  const flowAcross = direction === 'right' || direction === 'left';
  for (const note of notes) {
    const sz = noteSize(note.label);
    const w = sz.w, h = sz.h;
    const ids = note.style!.pin!.split(',').map(t => t.trim());
    const box = (): R | undefined => {
      const targets = ids.map(byId).filter((r): r is R => !!r);
      if (!targets.length) return undefined;
      const x0 = Math.min(...targets.map(t => t.x)), y0 = Math.min(...targets.map(t => t.y));
      return { x: x0, y: y0, w: Math.max(...targets.map(t => t.x + t.w)) - x0, h: Math.max(...targets.map(t => t.y + t.h)) - y0 };
    };
    const homeOf = (tb: R | undefined) => tb ? scene.groups.filter(g => inside(tb, g)).sort((a, b) => a.w * a.h - b.w * b.h)[0] : undefined;
    const want = note.style?.side as Side | 'over' | undefined;
    let tb = box();
    let r: R | undefined, side: Side = 'right', nearCost = HARD;

    // 1. the nearest clear spot beside the target
    const near = (t: R): [Side, number, number][] => {
      const cx = t.x + t.w / 2, cy = t.y + t.h / 2, out: [Side, number, number][] = [];
      for (const dy of [0, -(h / 2 + 12), h / 2 + 12]) out.push(['right', t.x + t.w + GAP, cy - h / 2 + dy]);
      for (const dx of [0, w / 2 + 16, -(w / 2 + 16)]) out.push(['bottom', cx - w / 2 + dx, t.y + t.h + GAP]);
      for (const dx of [0, w / 2 + 16, -(w / 2 + 16)]) out.push(['top', cx - w / 2 + dx, t.y - GAP - h]);
      for (const dy of [0, -(h / 2 + 12), h / 2 + 12]) out.push(['left', t.x - GAP - w, cy - h / 2 + dy]);
      // just outside each group around the target, level with it, so a full group need not open a gap
      for (const g of scene.groups.filter(g => inside(t, g))) {
        out.push(['right', g.x + g.w + CLEAR + 4, cy - h / 2], ['left', g.x - CLEAR - 4 - w, cy - h / 2]);
        out.push(['bottom', cx - w / 2, g.y + g.h + CLEAR + 4], ['top', cx - w / 2, g.y - CLEAR - 4 - h]);
      }
      return out;
    };
    if (tb) {
      const home = homeOf(tb);
      near(tb).forEach(([sd, x, y], order) => {
        const c = { x, y, w, h };
        const score = covers(scene, c, home) + Math.min(order, 12) * 0.5 + (want && want !== sd && want !== 'over' ? 40 : 0);
        if (score < nearCost) { nearCost = score; r = c; side = sd; }
      });
    }

    // 2. none: open a gap next to the target, across the whole drawing, and sit in it. Try every side and keep the
    // best: inside the target's own group, then nearest the target, then the side that suits the flow.
    if (tb && nearCost > 6) {
      const order: Side[] = flowAcross ? ['top', 'bottom', 'right', 'left'] : ['right', 'left', 'top', 'bottom'];
      const before = snapshot(scene);
      const tryGap = (sd: Side): { r: R; nt: R; cost: number } | undefined => {
        const axis = sd === 'top' || sd === 'bottom' ? 'y' : 'x';
        const size = (axis === 'y' ? h : w) + 2 * GAP;
        const dir = sd === 'top' || sd === 'left' ? -1 : 1;
        const t = tb!;
        const start = axis === 'y' ? (dir < 0 ? t.y - CLEAR : t.y + t.h + CLEAR) : (dir < 0 ? t.x - CLEAR : t.x + t.w + CLEAR);
        const cut = freeCut(scene, axis, start, dir);
        // what the gap disturbs: other groups it stretches and arrows it lengthens
        const len = axis === 'y' ? 'h' : 'w', off = axis === 'x' ? 0 : 1;
        const stretched = scene.groups.filter(g => !g.style?.legend && g[axis] < cut && g[axis] + g[len] > cut && !inside(t, g)).length;
        const longer = scene.edges.filter(e => {
          const v = e.points.filter((_, i) => i % 2 === off);
          return v.some(p => p < cut) && v.some(p => p > cut);
        }).length;
        openGap(scene, axis, cut, size);
        const nt = box()!, home = homeOf(nt);
        // slide along the gap from level with the target outwards until clear
        const span = axis === 'y' ? scene.width : scene.height;
        const centre = axis === 'y' ? nt.x + nt.w / 2 - w / 2 : nt.y + nt.h / 2 - h / 2;
        // a few coarse steps, not a 12px sweep of the whole drawing: that sweep was quadratic in notes × edges
        for (let d = 0; d <= Math.min(span, 480); d += 48) for (const s of d ? [d, -d] : [0]) {
          const c = axis === 'y' ? { x: centre + s, y: cut + GAP, w, h } : { x: cut + GAP, y: centre + s, w, h };
          if (c.x < MARGIN / 2 || c.y < MARGIN / 2) continue;
          const score = covers(scene, c, home);
          if (score < HARD) {
            const dist = Math.hypot(c.x + w / 2 - (nt.x + nt.w / 2), c.y + h / 2 - (nt.y + nt.h / 2));
            const pref = order.indexOf(sd) * 2 + (want && want !== 'over' && want !== sd ? 40 : 0);
            return { r: c, nt, cost: score + 10 + dist / 16 + pref + 30 * stretched + 8 * longer };
          }
        }
        return undefined;
      };
      let pick: Side | undefined, bestCost = nearCost;
      for (const sd of order) {
        const res = tryGap(sd);
        if (res && res.cost < bestCost) { bestCost = res.cost; pick = sd; }
        restore(scene, before);
      }
      if (pick) { const res = tryGap(pick)!; r = res.r; tb = res.nt; side = pick; }
    }

    // 3. still nowhere (or nothing to pin to): beyond the drawing, level with the target
    if (!r) {
      const right = Math.max(MARGIN, ...scene.nodes.map(n => n.x + n.w), ...scene.groups.map(g => g.x + g.w));
      const cy = tb ? tb.y + tb.h / 2 : MARGIN + h / 2;
      r = { x: right + GAP, y: Math.max(MARGIN, cy - h / 2), w, h };
      side = 'right';
    }
    const sn: SceneNode = { id: note.id, ...r, shape: 'note', lines: sz.lines, style: { ...note.style } };
    scene.nodes.push(sn);
    if (tb) scene.edges.push(connector(note.id, ids[0], r, tb, side));
  }
  // fit the canvas to everything
  let minX = Infinity, minY = Infinity, maxX = scene.width - MARGIN, maxY = scene.height - MARGIN;
  for (const r of [...scene.nodes, ...scene.groups]) { minX = Math.min(minX, r.x); minY = Math.min(minY, r.y); maxX = Math.max(maxX, r.x + r.w); maxY = Math.max(maxY, r.y + r.h); }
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

type Snap = { nodes: number[][]; groups: number[][]; edges: { p: number[]; l?: number[] }[]; w: number; h: number };
function snapshot(s: Scene): Snap {
  return {
    nodes: s.nodes.map(n => [n.x, n.y]), groups: s.groups.map(g => [g.x, g.y, g.w, g.h]),
    edges: s.edges.map(e => ({ p: [...e.points], l: e.label && [e.label.x, e.label.y] })), w: s.width, h: s.height,
  };
}
function restore(s: Scene, k: Snap): void {
  s.nodes.forEach((n, i) => { [n.x, n.y] = k.nodes[i]; });
  s.groups.forEach((g, i) => { [g.x, g.y, g.w, g.h] = k.groups[i]; });
  s.edges.forEach((e, i) => { e.points = [...k.edges[i].p]; if (e.label && k.edges[i].l) [e.label.x, e.label.y] = k.edges[i].l!; });
  s.width = k.w; s.height = k.h;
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
