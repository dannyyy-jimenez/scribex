import { checkBudget } from './budget.ts';
import { quality } from './quality.ts';
import type { Doc, Edge } from '@scribex/core';
import type { Scene, SceneNode } from './types.ts';
import { textWidth, wrap } from './measure.ts';

/**
 * Distance from +, *, / and Math.sqrt. Math.hypot is not correctly rounded and follows libm, so Node and workerd
 * disagree in the last bit and a force simulation diverges. Math.sqrt is correctly rounded, so this matches on both.
 */
function hypot(x: number, y: number): number {
  const ax = Math.abs(x), ay = Math.abs(y);
  const max = ax > ay ? ax : ay, min = ax > ay ? ay : ax;
  if (max === 0) return 0;
  const q = min / max;
  return max * Math.sqrt(1 + q * q);
}

const TAU = 6.283185307179586;
const PI = 3.141592653589793;
/**
 * cos and sin from a fixed Taylor series on a reduced argument. Math.cos and Math.sin call libm and differ between
 * Node and workerd; every step here is an IEEE-754 operation, so the start positions match.
 */
function cosSin(rad: number): { c: number; s: number } {
  let x = rad % TAU;
  if (x < 0) x += TAU;
  if (x > PI) x -= TAU;
  const x2 = x * x;
  let sin = 0, term = x;
  for (let k = 1; k <= 19; k += 2) { sin += term; term *= -x2 / ((k + 1) * (k + 2)); }
  let cos = 0;
  term = 1;
  for (let k = 0; k <= 18; k += 2) { cos += term; term *= -x2 / ((k + 1) * (k + 2)); }
  return { c: cos, s: sin };
}

/** Same tenth-pixel rounding the layered layout uses, so CLI and Workers emit the same coordinates. */
const r1 = (v: number) => Math.round(v * 10) / 10;
/** Extra air between a circle and a chord it does not belong to. Quality shrinks boxes by 2px, so this stays clear after rounding. */
const CHORD_PAD = 10;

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
    // Lint score first. A tenth of a point does not justify an extra crossing: the service
    // graph's limit is a hard one, and straight chords have no bends to spend on it.
    const penalty = -q.score * 100 + overlaps * 50 + q.crossings * 15 + q.bends * 5;
    if (penalty < best) { best = penalty; Object.assign(s, candidate); }
    if (!overlaps && !q.crossings && !q.bends) break;
  }
  // Near-complete graphs up to 16 nodes cannot be shoved off their chords. A regular polygon keeps every straight
  // chord clear of the other nodes. Keep it when it scores at least as well, so a sparser graph stays on the force layout.
  if (doc.nodes.size >= 4 && doc.nodes.size <= 16 && doc.edges.size / doc.nodes.size > 3.2) {
    const circle: Scene = { ...s, nodes: [], edges: [], width: 0, height: 0 };
    if (placeOnCircle(doc, circle)) {
      const qc = quality(circle), qf = quality(s);
      if (qc.bends === 0 && qc.nodeOverlaps === 0 && qc.edgeThroughNode <= qf.edgeThroughNode && qc.score >= qf.score) {
        s.nodes = circle.nodes; s.edges = circle.edges; s.width = circle.width; s.height = circle.height;
      }
    }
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
/** A node sitting on a chord is much more expensive than one extra crossing. */
function drawingCost(items: Body[], links: { a: Body; b: Body }[]) {
  const ends = links.map(({ a, b }) => [rim(a, b), rim(b, a)] as [Pt, Pt]);
  let cross = 0, through = 0;
  for (let i = 0; i < ends.length; i++) {
    for (const n of items) if (n !== links[i].a && n !== links[i].b && hitsBox(ends[i][0], ends[i][1], n, 1)) through++;
    for (let j = i + 1; j < ends.length; j++) if (segmentsCross(ends[i][0], ends[i][1], ends[j][0], ends[j][1])) cross++;
  }
  return through * 12 + cross;
}
/** Move or swap nodes so straight links cross less, without letting boxes overlap again. */
function untangle(items: Body[], links: { a: Body; b: Body }[]) {
  // Pair swaps rescore every edge pair. Above ~150 edges that blows the layout budget; the force sweep stands.
  if (items.length > 40 || links.length > 150 || !links.length) return;
  const clear = () => {
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) if (overlap(items[i], items[j])) return false;
    return true;
  };
  for (let pass = 0; pass < 3; pass++) {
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
  const dirs: [number, number][] = [[16, 0], [-16, 0], [0, 16], [0, -16], [32, 0], [-32, 0], [0, 32], [0, -32], [24, 24], [24, -24], [-24, 24], [-24, -24]];
  for (let pass = 0; pass < 3; pass++) {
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

/** Perpendicular distance from a point to the open segment ab, and the unit normal pointing away from the segment. */
function offChord(n: Body, a: Body, b: Body): { dist: number; nx: number; ny: number; on: boolean } | undefined {
  const abx = b.x - a.x, aby = b.y - a.y;
  const len2 = abx * abx + aby * aby || 1;
  const len = Math.sqrt(len2);
  const t = ((n.x - a.x) * abx + (n.y - a.y) * aby) / len2;
  if (t <= 0.05 || t >= 0.95) return;
  const cx = a.x + abx * t, cy = a.y + aby * t;
  let dx = n.x - cx, dy = n.y - cy;
  const dist = hypot(dx, dy);
  if (dist < 0.01) { dx = -aby / len; dy = abx / len; }
  else { dx /= dist; dy /= dist; }
  return { dist, nx: dx, ny: dy, on: true };
}

/**
 * Push every node off chords it is not an endpoint of, up to one radius per pass.
 * The required gap is the node radius plus padding, so the straight chord misses the circle.
 */
function shoveOffChords(items: Body[], links: { a: Body; b: Body }[], gain: number) {
  if (links.length > 150 || !links.length) return;
  for (const n of items) {
    let sx = 0, sy = 0;
    for (const { a, b } of links) {
      if (n === a || n === b) continue;
      const off = offChord(n, a, b);
      if (!off) continue;
      const need = Math.max(n.hw, n.hh) + CHORD_PAD;
      if (off.dist >= need) continue;
      const push = (need - off.dist) * gain;
      sx += off.nx * push;
      sy += off.ny * push;
    }
    const mag = hypot(sx, sy);
    const cap = Math.max(n.hw, n.hh);
    if (mag > cap) { sx *= cap / mag; sy *= cap / mag; }
    n.x += sx; n.y += sy;
  }
}

/** Exact push onto the free side of a chord that still cuts a circle. */
function clearChords(items: Body[], links: { a: Body; b: Body }[]) {
  if (items.length > 40 || links.length > 150 || !links.length) return;
  for (let pass = 0; pass < 8; pass++) {
    checkBudget();
    let moved = false;
    for (const { a, b } of links) {
      for (const hit of items) {
        if (hit === a || hit === b) continue;
        const p = rim(a, b), q = rim(b, a);
        if (!hitsBox(p, q, hit, 1)) continue;
        const off = offChord(hit, a, b);
        if (!off) continue;
        const need = Math.max(hit.hw, hit.hh) + CHORD_PAD;
        const push = Math.max(4, need - off.dist + 1);
        const x0 = hit.x, y0 = hit.y;
        const trySide = (sign: number) => {
          hit.x = x0 + off.nx * sign * push;
          hit.y = y0 + off.ny * sign * push;
          return !items.some(o => o !== hit && overlap(hit, o));
        };
        if (trySide(1) || trySide(-1)) { moved = true; continue; }
        hit.x = x0; hit.y = y0;
        // Neighbours are sitting in the clearance slot. Ease them along the same normal, then retry.
        const slotX = x0 + off.nx * push, slotY = y0 + off.ny * push;
        for (const o of items) {
          if (o === hit || o === a || o === b) continue;
          if (hypot(slotX - o.x, slotY - o.y) >= o.hw + hit.hw + 8) continue;
          const ox = o.x, oy = o.y;
          o.x += off.nx * hit.hw * 0.75;
          o.y += off.ny * hit.hw * 0.75;
          if (items.some(p => p !== o && overlap(p, o))) { o.x = ox; o.y = oy; }
        }
        if (trySide(1) || trySide(-1)) { moved = true; continue; }
        hit.x = x0; hit.y = y0;
        // The circle is boxed in. Rotate the chord by moving an endpoint into free space.
        const abx = b.x - a.x, aby = b.y - a.y, len = hypot(abx, aby) || 1;
        const px = -aby / len, py = abx / len;
        let swung = false;
        for (const node of [a, b]) {
          for (const sign of [1, -1]) {
            const sx = node.x, sy = node.y;
            node.x += px * sign * hit.hw;
            node.y += py * sign * hit.hw;
            const still = hitsBox(rim(a, b), rim(b, a), hit, 1);
            const bad = items.some(o => o !== node && overlap(o, node));
            if (!still && !bad) { swung = true; break; }
            node.x = sx; node.y = sy;
          }
          if (swung) break;
        }
        if (swung) moved = true;
      }
    }
    if (!moved) return;
  }
}

function rim(a: Body, toward: Pt): Pt {
  const dx = toward.x - a.x, dy = toward.y - a.y, len = hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  const t = 1 / Math.sqrt((ux / a.hw) ** 2 + (uy / a.hh) ** 2);
  return { x: a.x + ux * t, y: a.y + uy * t };
}

/** Rest length grows with edges per node, and stops growing once a third circle fits beside a chord. */
function spreadOf(n: number, m: number): number {
  const perNode = m / Math.max(1, n);
  return 1 + 0.18 * Math.min(1.6, Math.max(0, perNode - 1.4));
}

/** Separate, pull nodes off chords, then untangle crossings without putting a node back on a line. */
function settle(items: Body[], links: { a: Body; b: Body }[]) {
  if (links.length > 150) { separate(items); return; }
  // Near-complete graphs cannot clear every chord without a much larger canvas, and that
  // canvas costs more in the lint score than the hits it removes. Leave those placements alone.
  if (links.length / Math.max(1, items.length) > 3.2) return;
  separate(items);
  for (let i = 0; i < 5; i++) { checkBudget(); shoveOffChords(items, links, 0.7); }
  separate(items);
  untangle(items, links);
  for (let i = 0; i < 6; i++) { checkBudget(); shoveOffChords(items, links, 1); }
  separate(items);
  clearChords(items, links);
  untangle(items, links);
  clearChords(items, links);
}

function paint(s: Scene, items: Body[], links: { e: Edge; a: Body; b: Body }[], labelDy: number) {
  // No nodes: the +/-Infinity start below never moves, and width/height become non-finite.
  // Other empty diagrams keep the 64px canvas chart() starts with.
  if (!items.length) {
    if (!Number.isFinite(s.width) || s.width <= 0) s.width = 64;
    if (!Number.isFinite(s.height) || s.height <= 0) s.height = 64;
    return;
  }
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const a of items) {
    left = Math.min(left, a.x - a.hw); top = Math.min(top, a.y - a.hh);
    right = Math.max(right, a.x + a.hw); bottom = Math.max(bottom, a.y + a.hh);
  }
  const dx0 = 32 - left, dy0 = 32 - top;
  for (const a of items) { a.x += dx0; a.y += dy0; }
  for (const a of items) {
    s.nodes.push({ id: a.id, x: r1(a.x - a.hw), y: r1(a.y - a.hh), w: r1(2 * a.hw), h: r1(2 * a.hh),
      lines: a.lines, style: a.style, shape: 'circle' });
  }
  s.width = Math.ceil(right + dx0 + 32);
  s.height = Math.ceil(bottom + dy0 + 32);
  for (const { a, b, e } of links) {
    const p = rim(a, b), q = rim(b, a);
    const points = [r1(p.x), r1(p.y), r1(q.x), r1(q.y)];
    let label: Scene['edges'][number]['label'];
    if (e.label) {
      const w = textWidth(e.label, 11) + 10;
      const mx = (points[0] + points[2]) / 2, my = (points[1] + points[3]) / 2;
      label = { lines: [e.label], x: r1(mx - w / 2), y: r1(my + labelDy), w: r1(w), h: 18 };
      for (const n of items) {
        const box = { x: n.x - n.hw, y: n.y - n.hh, w: 2 * n.hw, h: 2 * n.hh };
        if (label.x < box.x + box.w && box.x < label.x + label.w && label.y < box.y + box.h && box.y < label.y + label.h)
          label.y = r1(box.y + box.h + 4);
      }
    }
    s.edges.push({ ...e, points, label });
  }
}

/** Regular polygon. The radius is the smallest one whose straight chords miss every other node. */
function placeOnCircle(doc: Doc, s: Scene): boolean {
  const list = [...doc.nodes.values()];
  const n = list.length;
  const items: Body[] = list.map(node => {
    if (n > 12) {
      const body = forceBody(node.label);
      return { id: node.id, lines: body.lines, style: node.style, hw: body.hw, hh: body.hh, x: 0, y: 0, dx: 0, dy: 0 };
    }
    const r = Math.max(32, textWidth(node.label, 14, true) / 2 + 12);
    return { id: node.id, lines: [node.label], style: node.style, hw: r, hh: r, x: 0, y: 0, dx: 0, dy: 0 };
  });
  const index = new Map(items.map(a => [a.id, a]));
  const links: { e: Edge; a: Body; b: Body }[] = [];
  for (const e of doc.edges.values()) {
    if (e.from === e.to) throw Error('Use a flowchart for self loops');
    const a = index.get(e.from), b = index.get(e.to);
    if (a && b) links.push({ e, a, b });
  }
  if (links.length < n) return false;
  const reach = Math.max(...items.map(a => Math.max(a.hw, a.hh)));
  const gap = cosSin(PI / n).s;
  let lo = gap > 0 ? (2 * reach + 16) / (2 * gap) : reach * 4;
  let hi = Math.max(lo * 8, reach * 16);
  const place = (R: number) => {
    for (let i = 0; i < n; i++) {
      const t = cosSin((TAU * i) / n);
      items[i].x = R * t.c; items[i].y = R * t.s;
    }
  };
  const clear = (R: number) => {
    place(R);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (overlap(items[i], items[j])) return false;
    for (const { a, b } of links) {
      const p = rim(a, b), q = rim(b, a);
      for (const node of items) if (node !== a && node !== b && hitsBox(p, q, node, 2)) return false;
    }
    return true;
  };
  if (!clear(hi)) return false;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (clear(mid)) hi = mid; else lo = mid;
  }
  if (!clear(hi)) return false;
  paint(s, items, links, n > 12 ? -20 : -9);
  return s.nodes.length === n;
}

function simulate(doc: Doc, s: Scene, step: number, prev?: Scene) {
  // The docs example and other tiny graphs already score near 100 with a short sweep.
  // The heavier search below is for the graphs that fall apart past about 10 nodes.
  if (doc.nodes.size <= 12) return simulateCompact(doc, s, step, prev);
  const old = new Map(prev?.nodes.map(n => [n.id, n]));
  const items: Body[] = [...doc.nodes.values()].map((n, i) => {
    const body = forceBody(n.label);
    const p = old.get(n.id);
    const ang = cosSin(i * step), rad = 48 + Math.sqrt(i) * (body.hw + body.hh + 28);
    return { id: n.id, lines: body.lines, style: n.style, hw: body.hw, hh: body.hh,
      x: p ? p.x + p.w / 2 - prev!.width / 2 : rad * ang.c,
      y: p ? p.y + p.h / 2 - prev!.height / 2 : rad * ang.s, dx: 0, dy: 0 };
  });
  const index = new Map(items.map(a => [a.id, a]));
  const links = [...doc.edges.values()].map(e => {
    if (e.from === e.to) throw Error('Use a flowchart for self loops');
    return { e, a: index.get(e.from)!, b: index.get(e.to)! };
  });
  const n = items.length;
  const steps = n <= 30 ? 220 : n <= 80 ? 100 : 50;
  const k = (100 + Math.min(n, 24)) * spreadOf(n, links.length);
  const shove = links.length <= 150 && links.length / n <= 3.2 && links.length / n >= 1.15;
  for (let tick = 0; tick < steps; tick++) {
    if ((tick & 15) === 0) checkBudget();
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) {
      const a = items[i], b = items[j];
      const x = b.x - a.x, y = b.y - a.y, d = hypot(x, y) || 0.5;
      const rep = (k * k) / d;
      const ux = x / d, uy = y / d;
      a.dx -= ux * rep; a.dy -= uy * rep; b.dx += ux * rep; b.dy += uy * rep;
    }
    for (const { a, b } of links) {
      const x = b.x - a.x, y = b.y - a.y, d = hypot(x, y) || 0.5;
      const att = (d * d) / k;
      const ux = x / d, uy = y / d;
      a.dx += ux * att; a.dy += uy * att; b.dx -= ux * att; b.dy -= uy * att;
    }
    const temp = k * (1 - tick / steps);
    for (const a of items) {
      const d = hypot(a.dx, a.dy) || 1;
      const lim = Math.min(d, temp);
      a.x += a.dx / d * lim * 0.85 + -a.x * 0.002;
      a.y += a.dy / d * lim * 0.85 + -a.y * 0.002;
      a.dx = a.dy = 0;
    }
    if (shove && (tick & 3) === 0) shoveOffChords(items, links, 0.35);
  }
  // Chord clearance against the plain straight layout. Keep whichever scores higher, so a
  // graph whose crossings were already low is not opened up for nothing.
  const snap = items.map(a => ({ x: a.x, y: a.y }));
  const relink = (bodies: Body[]) => {
    const by = new Map(bodies.map(b => [b.id, b]));
    return links.map(({ e, a, b }) => ({ e, a: by.get(a.id)!, b: by.get(b.id)! }));
  };
  const opened = items.map(a => ({ ...a }));
  const openedLinks = relink(opened);
  settle(opened, openedLinks);
  const openScene: Scene = { ...s, nodes: [], edges: [], width: 0, height: 0 };
  paint(openScene, opened, openedLinks, -20);
  items.forEach((a, i) => { a.x = snap[i].x; a.y = snap[i].y; });
  separate(items);
  untangle(items, links);
  separate(items);
  const plainScene: Scene = { ...s, nodes: [], edges: [], width: 0, height: 0 };
  paint(plainScene, items, links, -20);
  const winner = quality(openScene).score >= quality(plainScene).score ? openScene : plainScene;
  s.nodes = winner.nodes; s.edges = winner.edges; s.width = winner.width; s.height = winner.height;
}

function simulateCompact(doc: Doc, s: Scene, step: number, prev?: Scene) {
  const old = new Map(prev?.nodes.map(n => [n.id, n]));
  const items = [...doc.nodes.values()].map((n, i) => {
    const p = old.get(n.id), a = cosSin(i * step), ring = Math.sqrt(i) * 72;
    const r = Math.max(32, textWidth(n.label, 14, true) / 2 + 12);
    return { id: n.id, label: n.label, style: n.style, r,
      x: p ? p.x + p.w / 2 - prev!.width / 2 : ring * a.c,
      y: p ? p.y + p.h / 2 - prev!.height / 2 : ring * a.s, dx: 0, dy: 0 };
  });
  const index = new Map(items.map(a => [a.id, a]));
  const raw = [...doc.edges.values()].map(e => {
    if (e.from === e.to) throw Error('Use a flowchart for self loops');
    return { e, a: index.get(e.from)!, b: index.get(e.to)! };
  });
  const perNode = raw.length / Math.max(1, items.length);
  // Denser than about 1.2 edges per node needs a longer rest length so a third circle
  // fits beside a chord. Near-complete graphs stay at the short rest length: opening them
  // up adds crossings faster than it removes hits.
  const ideal = perNode > 3.2 ? 56 : 56 + 28 * Math.min(1.5, Math.max(0, perNode - 1.2));
  const shove = perNode <= 3.2 && raw.length <= 150;
  const move = (a: typeof items[number], b: typeof a, spring: boolean) => {
    const x = b.x - a.x, y = b.y - a.y, d = hypot(x, y) || 1;
    const gap = d - a.r - b.r;
    const f = (spring ? (gap - ideal) * 0.08 : Math.min(0, gap - 24) * 0.32 - 2000 / d ** 1.6) / d;
    a.dx += f * x; b.dx -= f * x; a.dy += f * y; b.dy -= f * y;
  };
  const bodiesOf = () => items.map(a => ({ id: a.id, lines: [a.label], style: a.style, hw: a.r, hh: a.r, x: a.x, y: a.y, dx: 0, dy: 0 }));
  for (let tick = 0; tick < 96; tick++) {
    if ((tick & 15) === 0) checkBudget();
    for (let i = 0; i < items.length; i++) for (let j = 0; j < i; j++) move(items[i], items[j], false);
    for (const { a, b } of raw) move(a, b, true);
    for (const a of items) {
      const t = (96 - tick) / 96;
      a.x += (a.dx - a.x * 0.008) * t; a.y += (a.dy - a.y * 0.008) * t;
      a.dx = a.dy = 0;
    }
    if (shove && (tick & 3) === 0) {
      const bodies = bodiesOf();
      const by = new Map(bodies.map(b => [b.id, b]));
      shoveOffChords(bodies, raw.map(({ a, b }) => ({ a: by.get(a.id)!, b: by.get(b.id)! })), 0.45);
      for (const body of bodies) { const item = index.get(body.id)!; item.x = body.x; item.y = body.y; }
    }
  }
  const placed: typeof items = [];
  for (const a of items.sort((p, q) => p.y - q.y || p.x - q.x)) {
    for (const b of placed) {
      const gapX = a.r + b.r + 8 - Math.abs(a.x - b.x);
      const gapY = a.r + b.r + 8 - Math.abs(a.y - b.y);
      if (gapX > 0 && gapY > 0) {
        if (gapX < gapY) a.x += (a.x >= b.x ? 1 : -1) * (gapX + 0.5);
        else a.y = Math.max(a.y, b.y + Math.sqrt((a.r + b.r + 8) ** 2 - (a.x - b.x) ** 2));
      }
    }
    placed.push(a);
  }
  const bodies = bodiesOf();
  const by = new Map(bodies.map(b => [b.id, b]));
  const links = raw.map(({ e, a, b }) => ({ e, a: by.get(a.id)!, b: by.get(b.id)! }));
  settle(bodies, links);
  paint(s, bodies, links, -9);
}
