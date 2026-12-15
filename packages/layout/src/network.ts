import { checkBudget } from './budget.ts';
import { quality } from './quality.ts';
import type { Doc, Edge } from '@scribex/core';
import type { Scene, SceneNode } from './types.ts';
import { textWidth, wrap } from './measure.ts';

/** Same tenth-pixel rounding the layered layout uses, so CLI and Workers emit the same coordinates. */
const r1 = (v: number) => Math.round(v * 10) / 10;
/** A detour past this many points is a scribble, not a route. */
const MAX_EDGE_POINTS = 10;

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

// Deterministic Fruchterman–Reingold. Node size is capped (a long label wraps or
// is cut; it does not inflate the circle). Small graphs try several starts and
// keep the one with the fewest crossings once boxes no longer overlap.
export function force(doc: Doc, s: Scene, prev?: Scene) {
  checkBudget();
  if (doc.nodes.size > 400) throw Error('Use force on a neighborhood of at most 400 nodes');
  // Untangle and a scored start per seed are quadratic in the edges. Past ~150 edges one start is enough.
  const dense = doc.edges.size > 150;
  const seeds = prev || doc.nodes.size > 40 || dense ? [2.399963] : [2.399963, 1.4, 3.61, 0.82, 1.927, 4.6, 2.1, 5.17];
  let best = Infinity;
  for (const step of seeds) {
    checkBudget();
    const candidate = { ...s, nodes: [], edges: [] };
    simulate(doc, candidate, step, prev);
    const q = quality(candidate);
    const overlaps = q.nodeOverlaps + q.labelOverlaps + q.edgeThroughNode;
    // The lint score, not the raw hit count: a detour that clears a node by crossing
    // everything else loses to the straighter drawing.
    const penalty = -q.score * 1000 + overlaps * 10 + q.crossings + q.bends;
    if (penalty < best) { best = penalty; Object.assign(s, candidate); }
    if (!overlaps && !q.crossings && !q.bends) break;
  }
}

interface Body { id: string; lines: string[]; style?: SceneNode['style']; hw: number; hh: number; x: number; y: number; dx: number; dy: number }
interface Pt { x: number; y: number }

function forceBody(label: string): { lines: string[]; hw: number; hh: number } {
  let lines = wrap(label, 84, 14, true);
  if (lines.length > 2) lines = [lines[0], lines.slice(1).join(' ')];
  lines = lines.map(l => {
    if (textWidth(l, 14, true) <= 140) return l;
    let cut = l;
    while (cut.length > 2 && textWidth(cut.trimEnd() + '…', 14, true) > 140) cut = cut.slice(0, -1);
    return cut.trimEnd() + '…';
  });
  let tw = 0;
  for (const l of lines) tw = Math.max(tw, textWidth(l, 14, true));
  const th = lines.length * 18;
  return { lines, hw: Math.max(26, tw / 2 + 12), hh: Math.max(26, th / 2 + 10) };
}

function separate(items: Body[]) {
  const pad = 8;
  for (let pass = 0; pass < 60; pass++) {
    let moved = false;
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      let dx = b.x - a.x, dy = b.y - a.y;
      const ox = a.hw + b.hw + pad - Math.abs(dx);
      const oy = a.hh + b.hh + pad - Math.abs(dy);
      if (ox <= 0 || oy <= 0) continue;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) dx = (i - j) || 1;
      const push = (ox < oy ? ox : oy) / 2 + 0.4;
      if (ox < oy) { const s = dx >= 0 ? 1 : -1; a.x -= s * push; b.x += s * push; }
      else { const s = dy >= 0 ? 1 : -1; a.y -= s * push; b.y += s * push; }
      moved = true;
    }
    if (!moved) return;
  }
}

function hitsBox(p: Pt, q: Pt, n: Body, inset = 3): boolean {
  // Liang–Barsky. quality() shrinks by 2px; a smaller inset clears that shell too.
  const x0 = n.x - n.hw + inset, y0 = n.y - n.hh + inset, x1 = n.x + n.hw - inset, y1 = n.y + n.hh - inset;
  if (x1 <= x0 || y1 <= y0) return false;
  let t0 = 0, t1 = 1;
  const dx = q.x - p.x, dy = q.y - p.y;
  const pp = [-dx, dx, -dy, dy], qq = [p.x - x0, x1 - p.x, p.y - y0, y1 - p.y];
  for (let i = 0; i < 4; i++) {
    if (pp[i] === 0) { if (qq[i] < 0) return false; continue; }
    const r = qq[i] / pp[i];
    if (pp[i] < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
    else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return t1 - t0 > 1e-6;
}

/** A tenth-pixel round can drag a cleared chord back into a circle. Keep a nudge only when the lint score rises. */
function repairRounding(scene: Scene) {
  const items: Body[] = scene.nodes.map(n => ({ id: n.id, lines: n.lines, hw: n.w / 2, hh: n.h / 2, x: n.x + n.w / 2, y: n.y + n.h / 2, dx: 0, dy: 0 }));
  let score = quality(scene).score;
  for (const e of scene.edges) {
    for (let i = 0; i + 3 < e.points.length; i += 2) {
      const p = { x: e.points[i], y: e.points[i + 1] }, q = { x: e.points[i + 2], y: e.points[i + 3] };
      const clip = items.some(n => n.id !== e.from && n.id !== e.to && hitsBox(p, q, n, 2));
      if (!clip) continue;
      const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy) || 1;
      const px = -dy / len, py = dx / len;
      const saved = e.points.slice(i, i + 4);
      let kept = false;
      for (const dist of [0.1, 0.2, 0.4, 0.8]) {
        for (const side of [1, -1]) {
          // Shift both ends, then each end on its own. The smallest move that raises the score wins.
          const shifts: [number, number][] = [[side * dist, side * dist], [side * dist, 0], [0, side * dist]];
          for (const [ds, dt] of shifts) {
            e.points[i] = r1(p.x + px * ds);
            e.points[i + 1] = r1(p.y + py * ds);
            e.points[i + 2] = r1(q.x + px * dt);
            e.points[i + 3] = r1(q.y + py * dt);
            const next = quality(scene).score;
            if (next > score + 1e-9) { score = next; kept = true; break; }
          }
          if (kept) break;
        }
        if (kept) break;
      }
      if (!kept) e.points.splice(i, 4, ...saved);
    }
  }
}

function polyHits(poly: Pt[], obstacles: Body[], inset: number): number {
  let n = 0;
  for (let i = 0; i + 1 < poly.length; i++) for (const o of obstacles) if (hitsBox(poly[i], poly[i + 1], o, inset)) n++;
  return n;
}

function polyCross(a: Pt[], b: Pt[]): number {
  let n = 0;
  for (let i = 0; i + 1 < a.length; i++)
    for (let j = 0; j + 1 < b.length; j++)
      if (segmentsCross(a[i], a[i + 1], b[j], b[j + 1])) n++;
  return n;
}

/** Hits dominate, then crossings, then bends, so a wiggle is kept only when the picture is actually cleaner. */
function routeCost(poly: Pt[], obstacles: Body[], others: Pt[][], inset: number): number {
  let cross = 0;
  for (const other of others) cross += polyCross(poly, other);
  return polyHits(poly, obstacles, inset) * 100 + cross * 8 + Math.max(0, poly.length - 2) * 3;
}

function bendCandidates(a: Body, b: Body, obstacles: Body[], inset: number): Pt[][] {
  const straight = [rim(a, b), rim(b, a)];
  const out = [straight];
  const once = dodge(straight[0], straight[1], obstacles, inset);
  if (once.length > 2 && once.length <= MAX_EDGE_POINTS) out.push(once);
  if (once.length > 2 && once.length <= MAX_EDGE_POINTS) {
    const again: Pt[] = [once[0]];
    let capped = false;
    for (let i = 0; i + 1 < once.length; i++) {
      again.push(...dodge(once[i], once[i + 1], obstacles, inset).slice(1));
      if (again.length > MAX_EDGE_POINTS) { capped = true; break; }
    }
    if (!capped && again.length > 2 && again.length <= MAX_EDGE_POINTS) out.push(again);
  }
  return out;
}

/**
 * Straight chords first. A detour replaces one only when it lowers the edge's own cost
 * (fewer nodes cut, without a spray of new crossings). Two passes let a later edge see the routes already chosen.
 */
function routeAll(links: { a: Body; b: Body }[], obstaclesOf: (a: Body, b: Body) => Body[], inset: number): Pt[][] {
  const routes = links.map(({ a, b }) => [rim(a, b), rim(b, a)]);
  if (links.length > 150) return routes;
  for (let pass = 0; pass < 2; pass++) {
    checkBudget();
    for (let i = 0; i < links.length; i++) {
      const { a, b } = links[i];
      const obstacles = obstaclesOf(a, b);
      const others = routes.filter((_, j) => j !== i);
      let best = routes[i], bestCost = routeCost(best, obstacles, others, inset);
      for (const poly of bendCandidates(a, b, obstacles, inset)) {
        const cost = routeCost(poly, obstacles, others, inset);
        if (cost < bestCost || (cost === bestCost && poly.length < best.length)) { best = poly; bestCost = cost; }
      }
      routes[i] = best;
    }
  }
  return routes;
}

/** Bend a segment around node boxes so a straight chord does not cut through a neighbour. */
function dodge(start: Pt, end: Pt, obstacles: Body[], inset = 3): Pt[] {
  let pts = [start, end];
  for (let pass = 0; pass < 6; pass++) {
    const next = [pts[0]];
    let changed = false;
    for (let i = 0; i + 1 < pts.length; i++) {
      const p = pts[i], q = pts[i + 1];
      const hit = obstacles.find(n => hitsBox(p, q, n, inset));
      if (!hit) { next.push(q); continue; }
      changed = true;
      const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy) || 1;
      const px = -dy / len, py = dx / len;
      const side = (hit.x - (p.x + q.x) / 2) * px + (hit.y - (p.y + q.y) / 2) * py >= 0 ? -1 : 1;
      next.push({ x: hit.x + px * side * (hit.hw + 16), y: hit.y + py * side * (hit.hh + 16) });
      next.push(q);
    }
    pts = next;
    if (!changed || pts.length > 10) break;
  }
  return pts;
}

function overlap(a: Body, b: Body) {
  return Math.abs(a.x - b.x) < a.hw + b.hw + 8 && Math.abs(a.y - b.y) < a.hh + b.hh + 8;
}
function orient(ax: number, ay: number, bx: number, by: number, cx: number, cy: number) {
  const v = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  return Math.abs(v) < 1e-9 ? 0 : v > 0 ? 1 : -1;
}
function segmentsCross(p: Pt, q: Pt, r: Pt, s: Pt) {
  return orient(p.x, p.y, q.x, q.y, r.x, r.y) * orient(p.x, p.y, q.x, q.y, s.x, s.y) < 0
    && orient(r.x, r.y, s.x, s.y, p.x, p.y) * orient(r.x, r.y, s.x, s.y, q.x, q.y) < 0;
}
function drawingCost(items: Body[], links: { a: Body; b: Body }[]) {
  const ends = links.map(({ a, b }) => [rim(a, b), rim(b, a)] as [Pt, Pt]);
  let cross = 0, through = 0;
  for (let i = 0; i < ends.length; i++) {
    for (const n of items) if (n !== links[i].a && n !== links[i].b && hitsBox(ends[i][0], ends[i][1], n)) through++;
    for (let j = i + 1; j < ends.length; j++) if (segmentsCross(ends[i][0], ends[i][1], ends[j][0], ends[j][1])) cross++;
  }
  return cross * 100 + through;
}
/** Move or swap nodes so straight links cross less, without letting boxes overlap again. */
function untangle(items: Body[], links: { a: Body; b: Body }[]) {
  // Pair swaps rescore every edge pair. Above ~150 edges that blows the layout budget; the force sweep stands.
  if (items.length > 40 || links.length > 150 || !links.length) return;
  const clear = () => {
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) if (overlap(items[i], items[j])) return false;
    return true;
  };
  for (let pass = 0; pass < 2; pass++) {
    checkBudget();
    let improved = false;
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      const before = drawingCost(items, links);
      const ax = a.x, ay = a.y, bx = b.x, by = b.y;
      a.x = bx; a.y = by; b.x = ax; b.y = ay;
      if (!clear() || drawingCost(items, links) >= before) { a.x = ax; a.y = ay; b.x = bx; b.y = by; }
      else improved = true;
    }
    if (!improved) break;
  }
  const dirs: [number, number][] = [[32, 0], [-32, 0], [0, 32], [0, -32], [24, 24], [24, -24], [-24, 24], [-24, -24], [56, 0], [0, 56]];
  for (let pass = 0; pass < 2; pass++) {
    checkBudget();
    let improved = false;
    for (const a of items) {
      const base = drawingCost(items, links);
      const x0 = a.x, y0 = a.y;
      let best = base, bx = x0, by = y0;
      for (const [dx, dy] of dirs) {
        a.x = x0 + dx; a.y = y0 + dy;
        if (items.some(b => b !== a && overlap(a, b))) continue;
        const cost = drawingCost(items, links);
        if (cost < best) { best = cost; bx = a.x; by = a.y; }
      }
      a.x = bx; a.y = by;
      if (bx !== x0 || by !== y0) improved = true;
    }
    if (!improved) break;
  }
}

/** Slide a node off a straight chord when the gap is free, so the edge can stay straight. */
function clearChords(items: Body[], links: { a: Body; b: Body }[]) {
  if (items.length > 40 || links.length > 80 || !links.length) return;
  for (let pass = 0; pass < 4; pass++) {
    checkBudget();
    let moved = false;
    for (const { a, b } of links) {
      const p = rim(a, b), q = rim(b, a);
      const hit = items.find(n => n !== a && n !== b && hitsBox(p, q, n, 2));
      if (!hit) continue;
      const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy) || 1;
      const px = -dy / len, py = dx / len;
      const along = (hit.x - p.x) * (dx / len) + (hit.y - p.y) * (dy / len);
      if (along <= 0 || along >= len) continue;
      const signed = (hit.x - p.x) * px + (hit.y - p.y) * py;
      const side = signed >= 0 ? 1 : -1;
      const gap = Math.abs(signed);
      const need = Math.max(hit.hw, hit.hh) + 8;
      if (gap >= need) continue;
      const push = need - gap + 1;
      const x0 = hit.x, y0 = hit.y;
      hit.x += px * side * push;
      hit.y += py * side * push;
      if (items.some(o => o !== hit && overlap(hit, o))) { hit.x = x0; hit.y = y0; continue; }
      moved = true;
    }
    if (!moved) return;
  }
}

function rim(a: Body, toward: Pt): Pt {
  const dx = toward.x - a.x, dy = toward.y - a.y, len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  const t = 1 / Math.sqrt((ux / a.hw) ** 2 + (uy / a.hh) ** 2);
  return { x: a.x + ux * t, y: a.y + uy * t };
}

function simulate(doc: Doc, s: Scene, step: number, prev?: Scene) {
  // The docs example and other tiny graphs already score near 100 with a short sweep.
  // The heavier search below is for the graphs that fall apart past about 10 nodes.
  if (doc.nodes.size <= 12) return simulateCompact(doc, s, step, prev);
  const old = new Map(prev?.nodes.map(n => [n.id, n]));
  const items: Body[] = [...doc.nodes.values()].map((n, i) => {
    const body = forceBody(n.label);
    const p = old.get(n.id);
    const ang = i * step, rad = 48 + Math.sqrt(i) * (body.hw + body.hh + 28);
    return { id: n.id, lines: body.lines, style: n.style, hw: body.hw, hh: body.hh,
      x: p ? p.x + p.w / 2 - prev!.width / 2 : rad * Math.cos(ang),
      y: p ? p.y + p.h / 2 - prev!.height / 2 : rad * Math.sin(ang), dx: 0, dy: 0 };
  });
  const index = new Map(items.map(a => [a.id, a]));
  const links = [...doc.edges.values()].map(e => {
    if (e.from === e.to) throw Error('Use a flowchart for self loops');
    return { e, a: index.get(e.from)!, b: index.get(e.to)! };
  });
  const n = items.length;
  const steps = n <= 30 ? 220 : n <= 80 ? 100 : 50;
  const k = 100 + Math.min(n, 24);
  for (let tick = 0; tick < steps; tick++) {
    if ((tick & 15) === 0) checkBudget();
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) {
      const a = items[i], b = items[j];
      const x = b.x - a.x, y = b.y - a.y, d = Math.hypot(x, y) || 0.5;
      const rep = (k * k) / d;
      const ux = x / d, uy = y / d;
      a.dx -= ux * rep; a.dy -= uy * rep; b.dx += ux * rep; b.dy += uy * rep;
    }
    for (const { a, b } of links) {
      const x = b.x - a.x, y = b.y - a.y, d = Math.hypot(x, y) || 0.5;
      const att = (d * d) / k;
      const ux = x / d, uy = y / d;
      a.dx += ux * att; a.dy += uy * att; b.dx -= ux * att; b.dy -= uy * att;
    }
    const temp = k * (1 - tick / steps);
    for (const a of items) {
      const d = Math.hypot(a.dx, a.dy) || 1;
      const lim = Math.min(d, temp);
      a.x += a.dx / d * lim * 0.85 + -a.x * 0.002;
      a.y += a.dy / d * lim * 0.85 + -a.y * 0.002;
      a.dx = a.dy = 0;
    }
  }
  separate(items);
  untangle(items, links);
  separate(items);
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const a of items) {
    left = Math.min(left, a.x - a.hw); top = Math.min(top, a.y - a.hh);
    right = Math.max(right, a.x + a.hw); bottom = Math.max(bottom, a.y + a.hh);
  }
  const dx0 = 32 - left, dy0 = 32 - top;
  for (const a of items) { a.x += dx0; a.y += dy0; }
  for (const a of items) {
    const node: SceneNode = { id: a.id, x: r1(a.x - a.hw), y: r1(a.y - a.hh), w: r1(2 * a.hw), h: r1(2 * a.hh),
      lines: a.lines, style: a.style, shape: 'circle' };
    s.nodes.push(node);
  }
  s.width = Math.ceil(right + dx0 + 32);
  s.height = Math.ceil(bottom + dy0 + 32);
  // Dodging every edge of a near-complete graph builds the long polylines quality() then rescores.
  // Past 12 nodes this is the same dodge the service graph was tuned with.
  const dodgeEdges = n <= 60 && links.length <= 150;
  for (const { a, b, e } of links) {
    const obstacles = dodgeEdges ? items.filter(node => node !== a && node !== b) : [];
    let poly = dodge(rim(a, b), rim(b, a), obstacles);
    if (dodgeEdges && poly.length > 2) {
      const again: Pt[] = [poly[0]];
      for (let i = 0; i + 1 < poly.length; i++) again.push(...dodge(poly[i], poly[i + 1], obstacles).slice(1));
      poly = again;
    }
    const points: number[] = [];
    for (const p of poly) points.push(r1(p.x), r1(p.y));
    let label: Scene['edges'][number]['label'];
    if (e.label) {
      const w = textWidth(e.label, 11) + 10;
      let best = 0, bestLen = -1;
      for (let i = 0; i + 3 < points.length; i += 2) {
        const len = Math.hypot(points[i + 2] - points[i], points[i + 3] - points[i + 1]);
        if (len > bestLen) { bestLen = len; best = i; }
      }
      const mx = (points[best] + points[best + 2]) / 2, my = (points[best + 1] + points[best + 3]) / 2;
      label = { lines: [e.label], x: r1(mx - w / 2), y: r1(my - 20), w: r1(w), h: 18 };
      for (const n of items) {
        const box = { x: n.x - n.hw, y: n.y - n.hh, w: 2 * n.hw, h: 2 * n.hh };
        const L = label;
        if (L.x < box.x + box.w && box.x < L.x + L.w && L.y < box.y + box.h && box.y < L.y + L.h)
          L.y = box.y + box.h + 4;
      }
    }
    s.edges.push({ ...e, points, label });
  }
  // Rounding can pull one chord back into a circle. Keep a nudge only when the lint score rises.
  // A near-complete graph is all crossings; searching them blows the time budget.
  if (s.edges.length <= 150) repairRounding(s);
}

function simulateCompact(doc: Doc, s: Scene, step: number, prev?: Scene) {
  const old = new Map(prev?.nodes.map(n => [n.id, n]));
  const items = [...doc.nodes.values()].map((n, i) => {
    const p = old.get(n.id), a = i * step, ring = Math.sqrt(i) * 72;
    const r = Math.max(32, textWidth(n.label, 14, true) / 2 + 12);
    return { id: n.id, label: n.label, style: n.style, r,
      x: p ? p.x + p.w / 2 - prev!.width / 2 : ring * Math.cos(a),
      y: p ? p.y + p.h / 2 - prev!.height / 2 : ring * Math.sin(a), dx: 0, dy: 0 };
  });
  const index = new Map(items.map(a => [a.id, a]));
  const links = [...doc.edges.values()].map(e => {
    if (e.from === e.to) throw Error('Use a flowchart for self loops');
    return { e, a: index.get(e.from)!, b: index.get(e.to)! };
  });
  const move = (a: typeof items[number], b: typeof a, spring: boolean) => {
    const x = b.x - a.x, y = b.y - a.y, d = Math.hypot(x, y) || 1;
    const gap = d - a.r - b.r;
    const f = (spring ? (gap - 56) * 0.08 : Math.min(0, gap - 24) * 0.32 - 2000 / d ** 1.6) / d;
    a.dx += f * x; b.dx -= f * x; a.dy += f * y; b.dy -= f * y;
  };
  for (let tick = 0; tick < 96; tick++) {
    if ((tick & 15) === 0) checkBudget();
    for (let i = 0; i < items.length; i++) for (let j = 0; j < i; j++) move(items[i], items[j], false);
    for (const { a, b } of links) move(a, b, true);
    for (const a of items) {
      const t = (96 - tick) / 96;
      a.x += (a.dx - a.x * 0.008) * t; a.y += (a.dy - a.y * 0.008) * t;
      a.dx = a.dy = 0;
    }
  }
  const placed: typeof items = [];
  let left = Infinity, top = Infinity;
  for (const a of items.sort((a, b) => a.y - b.y || a.x - b.x)) {
    for (const b of placed) {
      const gapX = a.r + b.r + 8 - Math.abs(a.x - b.x);
      const gapY = a.r + b.r + 8 - Math.abs(a.y - b.y);
      if (gapX > 0 && gapY > 0) {
        if (gapX < gapY) a.x += (a.x >= b.x ? 1 : -1) * (gapX + 0.5);
        else a.y = Math.max(a.y, b.y + Math.sqrt((a.r + b.r + 8) ** 2 - (a.x - b.x) ** 2));
      }
    }
    placed.push(a);
    left = Math.min(left, a.x - a.r); top = Math.min(top, a.y - a.r);
  }
  const snapshot = items.map(a => ({ x: a.x, y: a.y }));
  // Plain keeps the packed places and the shortest detour that cuts fewer nodes (the #19 routing).
  // Tuned slides nodes off chords first, then keeps a bend only when the edge's own cost drops.
  // The higher lint score wins, so a sparse graph that was already clean is left alone.
  const plain = drawCompact(items, links, snapshot, false);
  const tuned = drawCompact(items, links, snapshot, true);
  const qp = quality(plain), qt = quality(tuned);
  const winner = qt.score > qp.score || (qt.score === qp.score && qt.edgeThroughNode <= qp.edgeThroughNode) ? tuned : plain;
  s.nodes = winner.nodes;
  s.edges = winner.edges;
  s.width = winner.width;
  s.height = winner.height;
}

function drawCompact(items: { id: string; label: string; style?: SceneNode['style']; r: number; x: number; y: number }[], links: { e: { label?: string; from: string; to: string; id: string; line: Scene['edges'][number]['line']; arrow: Scene['edges'][number]['arrow']; style?: Scene['edges'][number]['style'] }; a: { id: string }; b: { id: string } }[], snapshot: { x: number; y: number }[], tuned: boolean): Scene {
  const local = items.map((a, i) => ({ ...a, x: snapshot[i].x, y: snapshot[i].y }));
  const bodies: Body[] = local.map(a => ({ id: a.id, lines: [a.label], style: a.style, hw: a.r, hh: a.r, x: a.x, y: a.y, dx: 0, dy: 0 }));
  const byId = new Map(bodies.map(b => [b.id, b]));
  const pairs = links.map(({ a, b }) => ({ a: byId.get(a.id)!, b: byId.get(b.id)! }));
  if (tuned) {
    untangle(bodies, pairs);
    clearChords(bodies, pairs);
    for (const body of bodies) {
      const item = local.find(n => n.id === body.id)!;
      item.x = body.x; item.y = body.y;
    }
  }
  let left = Infinity, top = Infinity;
  for (const a of local) { left = Math.min(left, a.x - a.r); top = Math.min(top, a.y - a.r); }
  const scene: Scene = { direction: 'down', nodes: [], edges: [], groups: [], width: 0, height: 0, stats: { ms: 0, crossings: 0 } };
  for (const a of local) {
    a.x += 32 - left; a.y += 32 - top;
    scene.nodes.push({ id: a.id, x: r1(a.x - a.r), y: r1(a.y - a.r), w: r1(2 * a.r), h: r1(2 * a.r), lines: [a.label], style: a.style, shape: 'circle' });
    scene.width = Math.max(scene.width, Math.ceil(a.x + a.r + 32));
    scene.height = Math.max(scene.height, Math.ceil(a.y + a.r + 32));
  }
  const placed: Body[] = local.map(a => ({ id: a.id, lines: [a.label], style: a.style, hw: a.r, hh: a.r, x: a.x, y: a.y, dx: 0, dy: 0 }));
  const placedBy = new Map(placed.map(b => [b.id, b]));
  const placedPairs = links.map(({ a, b }) => ({ a: placedBy.get(a.id)!, b: placedBy.get(b.id)! }));
  const obstaclesOf = (a: Body, b: Body) => placed.filter(n => n !== a && n !== b);
  const routed = tuned ? routeAll(placedPairs, obstaclesOf, 1) : routeMinHits(placedPairs, obstaclesOf, 1);
  links.forEach(({ e }, li) => {
    const poly = routed[li];
    const points: number[] = [];
    for (const p of poly) points.push(r1(p.x), r1(p.y));
    let label: Scene['edges'][number]['label'];
    if (e.label) {
      const w = textWidth(e.label, 11) + 10;
      let best = 0, bestLen = -1;
      for (let i = 0; i + 3 < points.length; i += 2) {
        const len = Math.hypot(points[i + 2] - points[i], points[i + 3] - points[i + 1]);
        if (len > bestLen) { bestLen = len; best = i; }
      }
      label = { lines: [e.label], x: r1((points[best] + points[best + 2] - w) / 2), y: r1((points[best + 1] + points[best + 3]) / 2 - 9), w: r1(w), h: 18 };
    }
    scene.edges.push({ ...e, points, label });
  });
  return scene;
}

function routeMinHits(links: { a: Body; b: Body }[], obstaclesOf: (a: Body, b: Body) => Body[], inset: number): Pt[][] {
  return links.map(({ a, b }) => {
    const obstacles = obstaclesOf(a, b);
    const candidates = bendCandidates(a, b, obstacles, inset);
    let best = candidates[0], hits = polyHits(best, obstacles, inset);
    for (const poly of candidates) {
      const h = polyHits(poly, obstacles, inset);
      if (h < hits || (h === hits && poly.length < best.length)) { best = poly; hits = h; }
    }
    return best;
  });
}
