import { caption, decision, displayDoc } from './reading.ts';
import type { Doc, Node as DNode } from '@scribex/core';
import { FONT, NOTE, splitGroupLabel, splitLabel, textWidth, wrap } from './measure.ts';
import type { Direction, LayoutOptions, Scene, SceneEdge, SceneGroup, SceneNode } from './types.ts';
import { membershipOf, quality } from './quality.ts';
import { networkSimplex } from './nsimplex.ts';
import { placeNotes } from './notes.ts';
import { countCrossings, sift } from './order.ts';
import { checkBudget, withBudget } from './budget.ts';
import { assertDiagram } from './diagnose.ts';

const PAD_X = 20, PAD_Y = 12, MIN_W = 64, MIN_H = 44, BOX_MIN_W = 120;
const BOXY = new Set(['box', 'round', 'note', 'hexagon', 'pill', 'cylinder']);
const LABEL_SIZE = 11, LABEL_LH = 14, LABEL_PX = 6, LABEL_PY = 3;
const EDGE_SEP = 16, TRACK_SEP = 10, MARGIN = 32, GROUP_PAD = 20, GROUP_HEAD = 24;
const snap4 = (v: number) => Math.ceil(v / 4) * 4;
/** Drawn, but ignored by ranking and crossing reduction. `[soft]` or `[constraint=false]`. */
const isSoftEdge = (e: { style?: { soft?: string; constraint?: string } }) => e.style?.soft === 'true' || e.style?.constraint === 'false';
function softRoute(a: SceneNode, b: SceneNode): number[] {
  const acx = a.x + a.w / 2, acy = a.y + a.h / 2, bcx = b.x + b.w / 2, bcy = b.y + b.h / 2;
  if (Math.abs(bcx - acx) >= Math.abs(bcy - acy)) {
    const right = bcx >= acx;
    const x1 = right ? a.x + a.w : a.x, x2 = right ? b.x : b.x + b.w;
    if (Math.abs(acy - bcy) < 1) return [x1, acy, x2, bcy];
    const mid = (x1 + x2) / 2;
    return [x1, acy, mid, acy, mid, bcy, x2, bcy];
  }
  const below = bcy >= acy;
  const y1 = below ? a.y + a.h : a.y, y2 = below ? b.y : b.y + b.h;
  if (Math.abs(acx - bcx) < 1) return [acx, y1, bcx, y2];
  const mid = (y1 + y2) / 2;
  return [acx, y1, acx, mid, bcx, mid, bcx, y2];
}
function softLoop(a: SceneNode): number[] {
  const x = a.x + a.w, y = a.y + a.h / 2;
  return [x, y - 8, x + 18, y - 8, x + 18, y + 8, x, y + 8];
}
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Size of a pinned sticky note: one block of regular text, left-aligned, behind an accent bar. */
export function noteSize(label: string, wrapW = 220): { w: number; h: number; lines: string[] } {
  const lines = wrap(label.replace(/\s*\|\s*/g, ' · '), wrapW, NOTE.size);
  let tw = 0;
  for (const l of lines) tw = Math.max(tw, textWidth(l, NOTE.size));
  return { w: snap4(tw + 2 * NOTE.padX + NOTE.accent), h: snap4(lines.length * NOTE.lineHeight + 2 * NOTE.padY), lines };
}

export function nodeSize(n: Pick<DNode, 'label' | 'shape'>, wrapW: number): { w: number; h: number; lines: string[]; sub?: string[] } {
  const round = n.shape === 'circle' || n.shape === 'diamond';
  const { title, desc } = splitLabel(n.label);
  const ww = round ? wrapW * 0.75 : wrapW;
  const lines = wrap(title, ww, FONT.size, true);
  const sub = desc ? wrap(desc, ww, FONT.subSize) : undefined;
  let tw = 0;
  for (const l of lines) tw = Math.max(tw, textWidth(l, FONT.size, true));
  if (sub) for (const l of sub) tw = Math.max(tw, textWidth(l, FONT.subSize));
  const th = lines.length * FONT.lineHeight + (sub ? FONT.subGap + sub.length * FONT.subLineHeight : 0);
  let w: number, h: number;
  const out = (w: number, h: number) => (sub ? { w, h, lines, sub } : { w, h, lines });
  if (n.shape === 'initial' || n.shape === 'final') return { w: 24, h: 24, lines: [] };
  switch (n.shape) {
    case 'text': return out(snap4(tw + 8), snap4(th + 8));
    case 'pill': h = th + 2 * PAD_Y; w = tw + h + 8; break;
    case 'cylinder': w = tw + 2 * PAD_X; h = th + 2 * PAD_Y + 14; break;
    case 'hexagon': h = th + 2 * PAD_Y; w = tw + 2 * PAD_X + h * 0.6; break;
    case 'note': w = tw + 2 * PAD_X + 10; h = th + 2 * PAD_Y; break;
    case 'circle': w = h = Math.max(Math.hypot(tw, th) + 20, MIN_H + 20); break;
    case 'diamond': h = th + tw * 0.3 + 28; w = tw / (1 - th / h) + 24; break;
    default: w = tw + 2 * PAD_X; h = th + 2 * PAD_Y;
  }
  if (n.shape === 'circle') { const d = Math.ceil(w / 8) * 8; return out(d, d); }
  // grid: widths on 16px, heights on 8px, so neighbouring components line up
  const minW = BOXY.has(n.shape) ? BOX_MIN_W : MIN_W;
  return out(Math.ceil(Math.max(w, minW) / 16) * 16, Math.ceil(Math.max(h, MIN_H) / 8) * 8);
}

/**
 * Nodes of a legend: a group titled Legend or Key (the id alone does not count) that no arrow touches. Its keys are
 * drawn as small chips, so the legend reads as a caption rather than as a step of the flow. Any number of keys: a
 * long legend wraps, it does not become a lane of boxes.
 */
export function legendNodes(doc: Pick<Doc, 'nodes' | 'edges' | 'groups'>): Set<string> {
  const out = new Set<string>();
  const named = (g: { id: string; label?: string }) => /^(legend|key)$/i.test(splitGroupLabel(g.label ?? '').label.trim());
  for (const g of doc.groups.values()) {
    if (!named(g)) continue;
    const ids = [...doc.nodes.values()].filter(n => n.group === g.id).map(n => n.id);
    if (!ids.length || ids.some(id => doc.nodes.get(id)!.shape === 'note')) continue;
    const set = new Set(ids);
    if ([...doc.edges.values()].some(e => set.has(e.from) || set.has(e.to))) continue;
    if ([...doc.groups.values()].some(c => c.parent === g.id)) continue;
    for (const id of ids) out.add(id);
  }
  return out;
}

/** A legend key: a 14px swatch in the key's role colour, then its label in caption text, on one line. */
function chipSize(n: Pick<DNode, 'label' | 'shape'>): { w: number; h: number; lines: string[]; sub?: string[] } {
  const label = splitLabel(n.label).title.replace(/\s+/g, ' ').trim();
  return { w: Math.ceil(KEY_SWATCH + 8 + textWidth(label, KEY_FONT)), h: 20, lines: [label] };
}
const KEY_SWATCH = 14, KEY_FONT = 13;

/**
 * The mark a legend key carries, borrowed from the change caption: + for something new, a dot for something changed,
 * − for something removed or failing; a plain swatch for anything else.
 */
export function keyGlyph(n: Pick<DNode, 'label' | 'style'>): 'added' | 'changed' | 'removed' | 'plain' {
  const t = splitLabel(n.label).title.toLowerCase();
  if (/\b(new|add(ed|s)?|creat(e|ed|es))\b/.test(t)) return 'added';
  if (/\b(modif(y|ied|ies)|chang(e|ed|es)|updat(e|ed|es)|edit(ed|s)?)\b/.test(t)) return 'changed';
  if (/\b(remov(e|ed|es)|delet(e|ed|es)|drop(ped|s)?|errors?|fail(s|ed|ure)?|stop(s|ped)?)\b/.test(t) || n.style?.role === 'error') return 'removed';
  return 'plain';
}

function labelSize(label: string) {
  const lines = wrap(label, 140, LABEL_SIZE);
  let tw = 0;
  for (const l of lines) tw = Math.max(tw, textWidth(l, LABEL_SIZE));
  return { w: Math.ceil(tw + 2 * LABEL_PX), h: lines.length * LABEL_LH + 2 * LABEL_PY, lines };
}

/** Weighted isotonic regression (pool adjacent violators): exact min Σw(y-t)² s.t. y non-decreasing. */
function pava(t: Float64Array, w: Float64Array, n: number, out: Float64Array) {
  const bw = new Float64Array(n), bv = new Float64Array(n), bn = new Int32Array(n);
  let k = 0;
  for (let i = 0; i < n; i++) {
    if (n > 32 && (i & 63) === 0) checkBudget();
    bw[k] = w[i]; bv[k] = t[i]; bn[k] = 1;
    while (k > 0 && bv[k - 1] > bv[k]) {
      const W = bw[k - 1] + bw[k];
      bv[k - 1] = (bv[k - 1] * bw[k - 1] + bv[k] * bw[k]) / W;
      bw[k - 1] = W; bn[k - 1] += bn[k]; k--;
    }
    k++;
  }
  let i = 0;
  for (let b = 0; b < k; b++) for (let j = 0; j < bn[b]; j++) out[i++] = bv[b];
}

/**
 * Optional diagram kinds, passed in so that a bundle only contains the kinds it uses. `layout` (all.ts) passes
 * all of them; `layoutFlowchart` passes none and handles flowcharts and state diagrams.
 */
export interface Kinds {
  sequence?: (doc: Doc, opts: LayoutOptions) => Scene;
  chart?: (doc: Doc, prev?: Scene, compare?: Doc) => Scene;
  heatGraph?: (doc: Doc, flow: (d: Doc) => Scene) => Scene;
}
const CHARTS = ['chart', 'heatmap', 'bubbles', 'pack', 'treemap', 'sunburst', 'force', 'sankey', 'density', 'voronoi'];
const missingKind = (type: string) =>
  Error(`layoutFlowchart does not handle type: ${type}. Use layout from @scribex/layout, which handles every type.`);

/** Lay out a flowchart or state diagram, without bundling sequence or chart code. */
export function layoutFlowchart(doc: Doc, opts: LayoutOptions = {}): Scene {
  return layoutWith({}, doc, opts);
}

/**
 * Lay out a document. Two coordinate strategies suit different shapes: rigid blocks (straight long edges,
 * best on deep graphs) and per-layer QP (balanced, best on small trees). Up to 150 nodes both run and the
 * better quality score wins; above that, blocks.
 */
export function layoutWith(kinds: Kinds, doc: Doc, opts: LayoutOptions = {}): Scene {
  assertDiagram(doc);
  const started = now();
  // A caller that already started the clock (lint, diagram_check) keeps that deadline.
  return withBudget(opts.budgetMs ?? 12_000, () => {
  const flow = !doc.meta.type || ['flowchart', 'flow', 'state', 'heatgraph'].includes(doc.meta.type);
  const reading = flow && opts.reading !== false;
  const display = reading ? displayDoc(doc) : doc;
  const draw = (o: LayoutOptions) => {
    if (doc.meta.type !== 'heatgraph') return layoutKind(kinds, display, o);
    if (!kinds.heatGraph) throw missingKind(doc.meta.type);
    return kinds.heatGraph(display, d => layoutKind(kinds, d, o));
  };
  const cue = reading && !doc.meta.focus ? decision(display, opts.prev?.decisionId) : undefined;
  const canFit = reading && !opts.placement && !doc.meta.spacing && opts.rankSep == null && opts.nodeSep == null &&
    doc.nodes.size <= 40 && doc.edges.size <= 60;
  const tight = { ...opts, rankSep: 32, nodeSep: 32 };
  let scene = draw(canFit && opts.prev?.compact ? tight : opts);
  if (canFit && opts.prev?.compact) scene.compact = true;
  // Keep the previous spacing on edit. First render can try a tighter rank gap.
  if (canFit && !opts.prev && (scene.height > 740 || scene.width > 1280)) {
    const candidate = draw(tight);
    const m = membershipOf(doc);
    const a = quality(scene, m), b = quality(candidate, m);
    const span = (s: Scene) => Math.max(s.width / 1280, s.height / 740);
    if (span(candidate) < span(scene) * 0.94 && b.crossings <= a.crossings && b.bends <= a.bends &&
      !b.nodeOverlaps && !b.edgeThroughNode && !b.labelOverlaps && !b.groupViolations) {
      scene = candidate;
      scene.compact = true;
    }
  }
  caption(scene, doc, cue, opts.compare);
  if (doc.meta.goal) {
    scene.goal = wrap(doc.meta.goal, Math.max(320, scene.width - 64), 14, true);
    for (const line of scene.goal) scene.width = Math.max(scene.width, 64 + Math.ceil(textWidth(line, 14, true)));
  }
  const focus = doc.meta.focus?.split(',').map(s => s.trim()).filter(Boolean);
  if (focus?.length) scene.focus = focus;
  scene.stats.ms = Math.round((now() - started) * 100) / 100;
  return scene;
  });
}

function layoutKind(kinds: Kinds, doc: Doc, opts: LayoutOptions): Scene {
  if (CHARTS.includes(doc.meta.type)) {
    if (!kinds.chart) throw missingKind(doc.meta.type);
    return kinds.chart(doc, opts.prev, opts.compare);
  }
  if (doc.meta.type === 'sequence') {
    if (!kinds.sequence) throw missingKind(doc.meta.type);
    return kinds.sequence(doc, opts);
  }
  // sticky notes are placed after the layout, beside what they are pinned to
  const notes = [...doc.nodes.values()].filter(n => n.shape === 'note' && n.style?.pin);
  if (!notes.length) return layoutFlow(doc, opts);
  const core: Doc = { meta: doc.meta, groups: doc.groups, nodes: new Map(doc.nodes), edges: new Map(doc.edges) };
  for (const n of notes) core.nodes.delete(n.id);
  for (const [id, e] of core.edges) if (!core.nodes.has(e.from) || !core.nodes.has(e.to)) core.edges.delete(id);
  const t0 = now();
  const scene = layoutFlow(core, opts);
  placeNotes(scene, notes, (opts.direction ?? doc.meta.direction) || 'down');
  scene.stats.ms = Math.round((now() - t0) * 100) / 100;
  return scene;
}

// A laptop window: packed layouts are judged by how large they show when fitted to it.
const SCREEN_W = 1600, SCREEN_H = 1000, BLOCK_GAP = 24;
const fitScale = (s: { width: number; height: number }) => Math.min(SCREEN_W / s.width, SCREEN_H / s.height, 1);

const LANE_GAP = 24, KEY_GAP = 22;
const laneScenes = new WeakSet<Scene>();

/**
 * A legend as a borderless key strip: its title, then its keys as small chips. Chips wrap inside `maxInner` (the lane
 * width) so a long key never stretches the lanes or turns the legend into a column of boxes.
 */
function legendStrip(doc: Doc, gid: string, ids: string[], maxInner: number): Scene {
  const g = doc.groups.get(gid)!;
  const label = splitGroupLabel(g.label ?? gid).label;
  const lw = Math.ceil(textWidth(label, 12, true));
  const chips = ids.map(id => ({ n: doc.nodes.get(id)!, ...chipSize(doc.nodes.get(id)!) }));
  const rowGap = 8;
  const limit = Math.max(maxInner, lw + 16 + Math.max(...chips.map(c => c.w)));
  let x = lw + 16, y = 0, rowH = 0, used = lw;
  const nodes: SceneNode[] = [];
  for (const c of chips) {
    if (nodes.length && x + c.w > limit) { y += Math.max(rowH, 20) + rowGap; x = 0; rowH = 0; }
    const node: SceneNode = { id: c.n.id, x: MARGIN + x, y: MARGIN + y, w: c.w, h: c.h, shape: c.n.shape, lines: c.lines };
    node.style = { ...(c.n.style ?? {}), key: keyGlyph(c.n) };
    nodes.push(node);
    rowH = Math.max(rowH, c.h);
    x += c.w + KEY_GAP;
    used = Math.max(used, x - KEY_GAP);
  }
  const h = y + Math.max(rowH, 20);
  const group: SceneGroup = { id: gid, x: MARGIN, y: MARGIN, w: used, h, label, depth: 0, style: { ...(g.style ?? {}), legend: 'true' } };
  return { width: used + 2 * MARGIN, height: h + 2 * MARGIN, direction: 'right', nodes, edges: [], groups: [group], stats: { ms: 0, crossings: 0 } };
}

/**
 * Swimlanes: each scenario group is a lane. Lanes stack one under another (side by side when the flow runs down),
 * start on one line and share one length, so their first steps line up. A legend sits above them as a key strip.
 */
function laneScene(doc: Doc, dir: Direction, parts: { scene: Scene; size: { w: number; h: number }; legend: boolean; group: string }[]): Scene {
  const horiz = dir === 'right' || dir === 'left';
  const scene: Scene = { width: 0, height: 0, direction: dir, nodes: [], edges: [], groups: [], stats: { ms: 0, crossings: 0 } };
  const lanes = parts.filter(p => !p.legend), keys = parts.filter(p => p.legend);
  const length = Math.max(...lanes.map(p => (horiz ? p.size.w : p.size.h)));
  let y = 0, x = 0, keysW = 0;
  const put = (p: (typeof parts)[number], dx: number, dy: number) => {
    const s = p.scene;
    dx -= MARGIN; dy -= MARGIN;
    for (const n of s.nodes) scene.nodes.push({ ...n, x: n.x + dx, y: n.y + dy });
    for (const g of s.groups) {
      const moved = { ...g, x: g.x + dx, y: g.y + dy };
      // the lane's own box runs the full lane length
      if (!p.legend && g.id === p.group) { if (horiz) moved.w = length - (g.x - MARGIN); else moved.h = length - (g.y - MARGIN); }
      scene.groups.push(moved);
    }
    for (const e of s.edges) scene.edges.push({ ...e, points: e.points.map((v, j) => v + (j % 2 ? dy : dx)), ...(e.label ? { label: { ...e.label, x: e.label.x + dx, y: e.label.y + dy } } : {}) });
    scene.stats.crossings += s.stats.crossings;
  };
  // key strips in a row above the lanes
  let keyRowH = 0;
  for (const k of keys) { put(k, MARGIN + x, MARGIN); x += k.size.w + 32; keyRowH = Math.max(keyRowH, k.size.h); keysW = x - 32; }
  y = keys.length ? keyRowH + LANE_GAP : 0;
  x = 0;
  let extent = 0;
  for (const p of lanes) {
    if (horiz) { put(p, MARGIN, MARGIN + y); y += p.size.h + LANE_GAP; }
    else { put(p, MARGIN + x, MARGIN + y); x += p.size.w + LANE_GAP; extent = Math.max(extent, p.size.h); }
  }
  const w = horiz ? Math.max(length, keysW) : Math.max(x - LANE_GAP, keysW);
  const h = horiz ? y - LANE_GAP : y + length;
  scene.width = Math.ceil(w + 2 * MARGIN); scene.height = Math.ceil(h + 2 * MARGIN);
  if (doc.meta.title) scene.title = doc.meta.title;
  if (doc.meta.theme) scene.theme = doc.meta.theme;
  scene.lanes = true;
  laneScenes.add(scene);
  return scene;
}

/**
 * Top-level groups and loose clusters that no arrow connects: each one is laid out on its own (a block with no arrows,
 * such as a legend, as a row) and the blocks are packed in rows, in source order, at the row width that shows the
 * drawing largest on a laptop screen. Undefined when the diagram is one connected piece.
 */
function packedBlocks(doc: Doc, opts: LayoutOptions): Scene | undefined {
  const m = membershipOf(doc);
  // block of a node: its top-level group, or a connected component of loose nodes
  const parent = new Map<string, string>();
  const find = (x: string): string => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x)!)!); x = parent.get(x)!; } return x; };
  const key = (id: string) => (m.get(id)?.length ? 'g:' + m.get(id)![0] : 'n:' + id);
  for (const id of doc.nodes.keys()) { const k = key(id); if (!parent.has(k)) parent.set(k, k); }
  for (const e of doc.edges.values()) {
    if (!doc.nodes.has(e.from) || !doc.nodes.has(e.to)) continue;
    const a = find(key(e.from)), b = find(key(e.to));
    if (a !== b) {
      // an arrow between two top-level groups ties the drawing together: keep the shared layout
      if (a.startsWith('g:') && b.startsWith('g:')) return undefined;
      parent.set(a.startsWith('g:') ? b : a, a.startsWith('g:') ? a : b);
    }
  }
  const order: string[] = [], members = new Map<string, string[]>();
  for (const id of doc.nodes.keys()) {
    const b = find(key(id));
    if (!members.has(b)) { members.set(b, []); order.push(b); }
    members.get(b)!.push(id);
  }
  if (order.length < 2 || order.length > 24) return undefined;
  const dir: Direction = opts.direction ?? ((doc.meta.direction as Direction) || 'down');
  const legend = legendNodes(doc);
  const isLegend = (b: string) => members.get(b)!.every(id => legend.has(id));
  // lanes: every block but a legend is exactly one top-level group, with every node inside it
  const lanes = order.filter(b => !isLegend(b));
  const laneMode = lanes.length >= 1 && lanes.length <= 8 && (lanes.length >= 2 || order.length > lanes.length) &&
    lanes.every(b => b.startsWith('g:') && members.get(b)!.every(id => (m.get(id)?.length ?? 0) > 0));
  const blockOf = (b: string) => {
    const ids = new Set(members.get(b)!);
    const groups = new Map([...doc.groups].filter(([gid]) => [...ids].some(id => m.get(id)!.includes(gid))));
    const edges = new Map([...doc.edges].filter(([, e]) => ids.has(e.from) && ids.has(e.to)));
    const nodes = new Map([...doc.nodes].filter(([id]) => ids.has(id)));
    // a block with no arrows (a legend, a palette) reads as a row whatever the flow direction
    const across = !edges.size && (dir === 'right' || dir === 'left') ? 'down' : dir;
    const { title: _t, ...meta } = doc.meta;
    const sub = { meta: { ...meta, direction: across }, groups, nodes, edges };
    // a legend's chips sit close together
    const keys = legendNodes(sub).size === nodes.size;
    return layoutFlow(sub, { ...opts, direction: across, ...(keys ? { nodeSep: 16 } : {}) });
  };
  if (laneMode) {
    const horiz = dir === 'right' || dir === 'left';
    const laneIds = order.filter(b => !isLegend(b));
    const laneBuilt = laneIds.map(blockOf);
    const laneSize = laneBuilt.map(s => ({ w: s.width - 2 * MARGIN, h: s.height - 2 * MARGIN }));
    const span = horiz
      ? Math.max(...laneSize.map(s => s.w))
      : laneSize.reduce((sum, s, i) => sum + s.w + (i ? LANE_GAP : 0), 0);
    const legendBuilt = new Map(order.filter(isLegend).map(b => [b, legendStrip(doc, b.slice(2), members.get(b)!, Math.max(64, span))]));
    return laneScene(doc, dir, order.map(b => {
      if (isLegend(b)) {
        const s = legendBuilt.get(b)!;
        return { scene: s, size: { w: s.width - 2 * MARGIN, h: s.height - 2 * MARGIN }, legend: true, group: b.slice(2) };
      }
      const i = laneIds.indexOf(b);
      return { scene: laneBuilt[i], size: laneSize[i], legend: false, group: b.slice(2) };
    }));
  }
  const blocks = order.map(blockOf);
  // content size of each block (layoutOnce leaves MARGIN on every side)
  const size = blocks.map(s => ({ w: s.width - 2 * MARGIN, h: s.height - 2 * MARGIN }));
  const arrange = (limit: number) => {
    const at: { x: number; y: number }[] = [];
    let x = 0, y = 0, rowH = 0, width = 0;
    size.forEach((b, i) => {
      if (x > 0 && x + b.w > limit) { y += rowH + BLOCK_GAP; x = 0; rowH = 0; }
      at[i] = { x, y };
      x += b.w + BLOCK_GAP; rowH = Math.max(rowH, b.h); width = Math.max(width, x - BLOCK_GAP);
    });
    return { at, width: width + 2 * MARGIN, height: y + rowH + 2 * MARGIN };
  };
  // try each place a row can break, keep the arrangement that shows largest
  const limits = new Set<number>([Math.max(...size.map(b => b.w))]);
  let run = 0;
  for (const b of size) { run += b.w + BLOCK_GAP; limits.add(run - BLOCK_GAP); }
  let best = arrange(Infinity);
  for (const l of limits) { const a = arrange(l); if (fitScale(a) > fitScale(best) + 1e-6) best = a; }
  const scene: Scene = { width: Math.ceil(best.width), height: Math.ceil(best.height), direction: dir, nodes: [], edges: [], groups: [], stats: { ms: 0, crossings: 0 } };
  blocks.forEach((s, i) => {
    const dx = best.at[i].x, dy = best.at[i].y;
    for (const n of s.nodes) scene.nodes.push({ ...n, x: n.x + dx, y: n.y + dy });
    for (const g of s.groups) scene.groups.push({ ...g, x: g.x + dx, y: g.y + dy });
    for (const e of s.edges) scene.edges.push({ ...e, points: e.points.map((v, j) => v + (j % 2 ? dy : dx)), ...(e.label ? { label: { ...e.label, x: e.label.x + dx, y: e.label.y + dy } } : {}) });
    scene.stats.crossings += s.stats.crossings;
  });
  if (doc.meta.title) scene.title = doc.meta.title;
  if (doc.meta.theme) scene.theme = doc.meta.theme;
  return scene;
}

function layoutFlow(doc: Doc, opts: LayoutOptions): Scene {
  // prev keeps node positions stable, but it must not drop swimlanes: a label edit, --compare and replay all pass the
  // previous scene, and the lanes (and the legend strip) stay when the groups are still unconnected.
  if (!opts.placement && doc.groups.size && doc.nodes.size <= 150 && !opts.unpacked) {
    const shared = layoutFlow(doc, { ...opts, unpacked: true });
    const packed = packedBlocks(doc, { ...opts, unpacked: true });
    if (!packed) return shared;
    // swimlanes are the convention for scenarios side by side: kept unless they show clearly smaller on a laptop screen.
    // Once a scene was lanes, a later layout keeps them while the structure still allows it.
    if (laneScenes.has(packed)) return opts.prev?.lanes || fitScale(packed) >= fitScale(shared) * 0.9 ? packed : shared;
    // packed when it shows at least as large and wastes clearly less of the canvas, so diagrams that already fit keep their layout
    const area = (sc: Scene) => sc.width * sc.height;
    return fitScale(packed) >= fitScale(shared) - 1e-6 && area(packed) < area(shared) * 0.85 ? packed : shared;
  }
  if (opts.placement || doc.nodes.size > 150) return layoutOnce(doc, opts);
  const t0 = now();
  // both placements share one ordering: it depends only on the graph
  const shared: Shared = {};
  const a = layoutOnce(doc, { ...opts, placement: 'blocks' }, shared);
  const b = layoutOnce(doc, { ...opts, placement: 'qp' }, shared);
  const m = membershipOf(doc);
  const best = quality(b, m).score > quality(a, m).score + 0.05 ? b : a;
  hangExits(best, doc);
  best.stats.ms = Math.round((now() - t0) * 100) / 100;
  return best;
}

/**
 * An exit that only a decision leads to, and that leads nowhere (an error, a stop), hangs right off its decision:
 * under it when the flow runs across, beside it when the flow runs down, joined by one short straight arrow. It moves
 * only when that spot is clear of boxes and arrows and stays inside exactly the groups it belongs to.
 */
function hangExits(scene: Scene, doc: Doc): void {
  const across = scene.direction === 'right' || scene.direction === 'left';
  const byId = new Map(scene.nodes.map(n => [n.id, n]));
  const outs = new Map<string, number>(), ins = new Map<string, number>();
  for (const e of doc.edges.values()) { outs.set(e.from, (outs.get(e.from) ?? 0) + 1); ins.set(e.to, (ins.get(e.to) ?? 0) + 1); }
  const member = membershipOf(doc);
  const pad = 12, GAP0 = 56;
  const hits = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }, p = 0) =>
    a.x < b.x + b.w + p && b.x < a.x + a.w + p && a.y < b.y + b.h + p && b.y < a.y + a.h + p;
  const within = (a: { x: number; y: number; w: number; h: number }, g: { x: number; y: number; w: number; h: number }) =>
    a.x >= g.x + 8 && a.y >= g.y + 28 && a.x + a.w <= g.x + g.w - 8 && a.y + a.h <= g.y + g.h - 8;
  for (const e of doc.edges.values()) {
    const d = byId.get(e.from), x = byId.get(e.to), se = scene.edges.find(s => s.id === e.id);
    if (!d || !x || !se || d === x || x.shape === 'note' || (outs.get(d.id) ?? 0) < 2 || ins.get(x.id) !== 1 || outs.get(x.id)) continue;
    // flowchart exits only: out of a decision, or into an error or stop. A store at the end of a service's arrows is a
    // layer of an architecture, not an exit, and stays where the layout put it.
    // An error or stop always hangs; any other branch of a decision only beside a path that goes on (when every
    // branch ends, none of them is the side exit).
    const goesOn = () => [...doc.edges.values()].some(o => o.from === d.id && o.to !== x.id && ((outs.get(o.to) ?? 0) > 0 || (ins.get(o.to) ?? 0) > 1));
    if (x.style?.role !== 'error' && !(d.shape === 'diamond' && goesOn())) continue;
    const cx = d.x + d.w / 2, cy = d.y + d.h / 2;
    // room for the arrow's label between the two
    const GAP = Math.max(GAP0, ((across ? se.label?.h : se.label?.w) ?? 0) + 32);
    const r = across ? { x: cx - x.w / 2, y: d.y + d.h + GAP, w: x.w, h: x.h } : { x: d.x + d.w + GAP, y: cy - x.h / 2, w: x.w, h: x.h };
    const pts = across ? [cx, d.y + d.h, cx, r.y] : [d.x + d.w, cy, r.x, cy];
    const seg = { x: Math.min(pts[0], pts[2]), y: Math.min(pts[1], pts[3]), w: Math.abs(pts[2] - pts[0]), h: Math.abs(pts[3] - pts[1]) };
    if (scene.nodes.some(n => n !== x && n !== d && (hits(r, n, pad) || hits(seg, n, 4)))) continue;
    const blocked = scene.edges.some(o => {
      if (o === se || o.from === x.id || o.to === x.id) return false;
      for (let i = 0; i + 3 < o.points.length; i += 2) {
        const os = { x: Math.min(o.points[i], o.points[i + 2]), y: Math.min(o.points[i + 1], o.points[i + 3]), w: Math.abs(o.points[i + 2] - o.points[i]), h: Math.abs(o.points[i + 3] - o.points[i + 1]) };
        if (hits(r, os, 6) || hits(seg, os, 2)) return true;
      }
      return !!o.label && hits(r, o.label, 6);
    });
    if (blocked) continue;
    const mine = member.get(x.id) ?? [];
    if (scene.groups.some(g => !mine.includes(g.id) && hits(r, g, 4))) continue;
    // its own groups grow to hold it, when the larger box runs into nothing else
    const grown = new Map<string, { x: number; y: number; w: number; h: number }>();
    for (const g of scene.groups) if (mine.includes(g.id) && !within(r, g)) {
      const right = Math.max(g.x + g.w, r.x + r.w + 8 + 12 * (mine.length - 1 - mine.indexOf(g.id)));
      const bottom = Math.max(g.y + g.h, r.y + r.h + 8 + 12 * (mine.length - 1 - mine.indexOf(g.id)));
      if (r.x < g.x + 8 || r.y < g.y + 28) { grown.clear(); grown.set('', g); break; }
      grown.set(g.id, { x: g.x, y: g.y, w: right - g.x, h: bottom - g.y });
    }
    if (grown.has('')) continue;
    const inside = (id: string) => (sid: string) => (member.get(sid) ?? []).includes(id);
    if ([...grown].some(([id, b]) =>
      scene.nodes.some(n => n !== x && !inside(id)(n.id) && hits(b, n, 4)) ||
      scene.groups.some(o => o.id !== id && !mine.includes(o.id) && !(doc.groups.get(o.id)?.parent === id) && hits(b, o, 4)))) continue;
    for (const g of scene.groups) { const b = grown.get(g.id); if (b) { g.w = b.w; g.h = b.h; } }
    scene.width = Math.max(scene.width, Math.ceil(Math.max(r.x + r.w, ...[...grown.values()].map(b => b.x + b.w)) + MARGIN));
    scene.height = Math.max(scene.height, Math.ceil(Math.max(r.y + r.h, ...[...grown.values()].map(b => b.y + b.h)) + MARGIN));
    x.x = r.x; x.y = r.y;
    se.points = pts;
    if (se.label) { se.label.x = (pts[0] + pts[2]) / 2 - se.label.w / 2; se.label.y = (pts[1] + pts[3]) / 2 - se.label.h / 2; }
  }
}

interface Shared {
  order?: { layers: number[][]; cross: number };
  /** the layered graph the order is over (set when `inspect` is true; for tests) */
  inspect?: boolean;
  graph?: { rank: number[]; down: number[][]; nodes: number };
}

const GROUP_TITLE = 12;
/** Width the group title needs, including the 14px inset on each side. */
function groupTitleNeed(label: string, desc?: string): number {
  let w = 28 + textWidth(label, GROUP_TITLE, true);
  if (desc) w += 8 + textWidth(desc, GROUP_TITLE, false);
  return Math.ceil(w);
}
/** Shorten `text` so it fits `maxW`, without splitting a surrogate pair. */
function ellipsize(text: string, maxW: number, size: number, bold: boolean): string {
  if (textWidth(text, size, bold) <= maxW) return text;
  const chars = Array.from(text);
  let lo = 0, hi = chars.length, best = '…';
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const s = chars.slice(0, mid).join('').trimEnd() + '…';
    if (textWidth(s, size, bold) <= maxW) { best = s; lo = mid + 1; }
    else hi = mid - 1;
  }
  return best;
}
/**
 * A group title is drawn in the header and is not part of the content size. Widen the box to fit it when that does
 * not run into another title; otherwise cut it, and keep the full text for the SVG `<title>`.
 */
function fitGroupTitles(groups: SceneGroup[], nodes: SceneNode[]) {
  const box = groups.map(g => ({ x: g.x, y: g.y, w: g.w }));
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    if (g.style?.legend || g.style?.frame) continue;
    const need = groupTitleNeed(g.label, g.desc);
    if (g.w >= need) continue;
    const o = box[i];
    let right = o.x + Math.min(need, 1600);
    const band = o.y + GROUP_HEAD;
    for (let j = 0; j < groups.length; j++) {
      if (j === i) continue;
      const p = box[j];
      if (p.x >= o.x + o.w - 1 && p.y < band && o.y < p.y + GROUP_HEAD) right = Math.min(right, p.x - 8);
    }
    for (const n of nodes) {
      if (n.x >= o.x + o.w - 1 && n.y < band && o.y < n.y + n.h) right = Math.min(right, n.x - 8);
    }
    g.w = Math.max(g.w, right - o.x);
    const room = g.w - 28;
    const titleW = textWidth(g.label, GROUP_TITLE, true);
    const descExtra = g.desc ? 8 + textWidth(g.desc, GROUP_TITLE, false) : 0;
    if (titleW + descExtra <= room + 0.5) continue;
    g.tip = g.desc ? `${g.label} | ${g.desc}` : g.label;
    if (g.desc && titleW + 8 < room) g.desc = ellipsize(g.desc, room - titleW - 8, GROUP_TITLE, false);
    else { g.label = ellipsize(g.label, Math.max(16, room), GROUP_TITLE, true); g.desc = undefined; }
  }
  const byDepth = [...groups].sort((a, b) => b.depth - a.depth);
  for (const g of byDepth) for (const p of groups) {
    if (p === g || p.depth >= g.depth) continue;
    if (g.x >= p.x - 1 && g.y >= p.y - 1 && g.x < p.x + p.w && g.y < p.y + p.h) {
      if (g.x + g.w + 12 > p.x + p.w) p.w = g.x + g.w + 12 - p.x;
      if (g.y + g.h + 12 > p.y + p.h) p.h = g.y + g.h + 12 - p.y;
    }
  }
}

/** Internal, for property tests: the crossing-minimised layer order of `doc` and the layered graph it orders. */
export function inspectOrder(doc: Doc, opts: LayoutOptions = {}): Required<Pick<Shared, 'order' | 'graph'>> {
  const shared: Shared = { inspect: true };
  layoutOnce(doc, opts, shared);
  return { order: shared.order!, graph: shared.graph! };
}

function layoutOnce(doc: Doc, opts: LayoutOptions, shared: Shared = {}): Scene {
  const t0 = now();
  const dir: Direction = opts.direction ?? ((doc.meta.direction as Direction) || 'down');
  const horiz = dir === 'right' || dir === 'left';
  const sp = doc.meta.spacing === 'compact' ? 0.75 : doc.meta.spacing === 'loose' ? 1.35 : 1;
  const nodeSep = (opts.nodeSep ?? 48) * sp, rankSep = (opts.rankSep ?? 64) * sp;
  const wrapW = opts.wrapWidth ?? 176;

  // ---------- nodes & sizes ----------
  const nodes = [...doc.nodes.values()];
  const N = nodes.length;
  const index = new Map<string, number>();
  nodes.forEach((n, i) => index.set(n.id, i));
  const legend = legendNodes(doc);
  const sizes = nodes.map(n => (legend.has(n.id) ? chipSize(n) : nodeSize(n, wrapW)));

  // group ancestry paths (outermost first)
  const pathCache = new Map<string, string[]>();
  const groupPath = (g: string | undefined): string[] => {
    if (!g || !doc.groups.has(g)) return [];
    let p = pathCache.get(g);
    if (!p) {
      p = [];
      const seen = new Set<string>();
      for (let c: string | undefined = g; c && doc.groups.has(c) && !seen.has(c); c = doc.groups.get(c)!.parent) { seen.add(c); p.unshift(c); }
      pathCache.set(g, p);
    }
    return p;
  };

  // ---------- edges ----------
  const allEdges = [...doc.edges.values()].filter(e => index.has(e.from) && index.has(e.to));
  // [soft] or [constraint=false]: drawn, but not a rank or crossing constraint
  const softEdges = allEdges.filter(isSoftEdge);
  const edges = allEdges.filter(e => e.from !== e.to && !isSoftEdge(e));
  const loops = allEdges.filter(e => e.from === e.to && !isSoftEdge(e));
  const E = edges.length;
  const eu = new Int32Array(E), ev = new Int32Array(E);
  edges.forEach((e, i) => { eu[i] = index.get(e.from)!; ev[i] = index.get(e.to)!; });
  const labels = edges.map(e => (e.label ? labelSize(e.label) : null));
  const loopLabels = loops.map(e => (e.label ? labelSize(e.label) : null));
  const loopExtra = new Float64Array(N);
  loops.forEach((e, i) => {
    const v = index.get(e.from)!;
    const l = loopLabels[i];
    loopExtra[v] = Math.max(loopExtra[v], 28 + (l ? (horiz ? l.h : l.w) + 6 : 0));
  });

  // ---------- 1. cycle breaking (DFS in declaration order, sources first) ----------
  const out: number[][] = Array.from({ length: N }, () => []);
  const indeg = new Int32Array(N);
  for (let e = 0; e < E; e++) { out[eu[e]].push(e); indeg[ev[e]]++; }
  const rev = new Uint8Array(E);
  {
    const state = new Uint8Array(N);
    const roots: number[] = [];
    for (let i = 0; i < N; i++) if (indeg[i] === 0) roots.push(i);
    for (let i = 0; i < N; i++) roots.push(i);
    const stack: number[] = [], it: number[] = [];
    for (const r of roots) {
      if (state[r]) continue;
      state[r] = 1; stack.push(r); it.push(0);
      while (stack.length) {
        const top = stack.length - 1, v = stack[top];
        if (it[top] < out[v].length) {
          const e = out[v][it[top]++], w = ev[e];
          if (state[w] === 1) rev[e] = 1;
          else if (state[w] === 0) { state[w] = 1; stack.push(w); it.push(0); }
        } else { state[v] = 2; stack.pop(); it.pop(); }
      }
    }
  }
  const du = new Int32Array(E), dv = new Int32Array(E);
  for (let e = 0; e < E; e++) { du[e] = rev[e] ? ev[e] : eu[e]; dv[e] = rev[e] ? eu[e] : ev[e]; }

  // ---------- 2. layering: longest path, then pull nodes toward their heavier side ----------
  const preds: number[][] = Array.from({ length: N }, () => []);
  const succs: number[][] = Array.from({ length: N }, () => []);
  for (let e = 0; e < E; e++) { succs[du[e]].push(e); preds[dv[e]].push(e); }
  const layer = new Int32Array(N);
  const topo: number[] = [];
  {
    const deg = new Int32Array(N);
    for (let e = 0; e < E; e++) deg[dv[e]]++;
    for (let i = 0; i < N; i++) if (!deg[i]) topo.push(i);
    for (let h = 0; h < topo.length; h++) {
      const v = topo[h];
      for (const e of succs[v]) {
        const w = dv[e];
        if (layer[w] < layer[v] + 1) layer[w] = layer[v] + 1;
        if (--deg[w] === 0) topo.push(w);
      }
    }
    // network simplex: minimum total edge length (parallel edges merged, weight = multiplicity)
    if (opts.layering !== 'longest-path' && E > 0) {
      const pm = new Map<number, number>();
      const ps: number[] = [], pd: number[] = [], pw: number[] = [];
      for (let e = 0; e < E; e++) {
        const k = du[e] * N + dv[e], i = pm.get(k);
        if (i === undefined) { pm.set(k, ps.length); ps.push(du[e]); pd.push(dv[e]); pw.push(1); } else pw[i]++;
      }
      checkBudget();
      networkSimplex(N, Int32Array.from(ps), Int32Array.from(pd), new Int32Array(ps.length).fill(1), Float64Array.from(pw), layer, N > 2000 ? 2000 : 10_000, checkBudget);
      checkBudget();
    }
    const order = [...topo].reverse().concat(topo);
    for (let pass = 0; pass < 30; pass++) {
      checkBudget();
      let changed = false;
      for (const v of order) {
        const inD = preds[v].length, outD = succs[v].length;
        if (inD === outD) continue;
        let lo = -Infinity, hi = Infinity;
        for (const e of preds[v]) lo = Math.max(lo, layer[du[e]] + 1);
        for (const e of succs[v]) hi = Math.min(hi, layer[dv[e]] - 1);
        const target = outD > inD ? hi : lo;
        if (Number.isFinite(target) && target !== layer[v] && target >= lo && target <= hi) { layer[v] = target; changed = true; }
      }
      if (!changed) break;
    }
    let min = Infinity;
    for (let i = 0; i < N; i++) min = Math.min(min, layer[i]);
    for (let i = 0; i < N; i++) layer[i] -= min;
  }
  // tiers: when every edge between two sibling groups runs one way, the later group starts after the earlier one
  // ends, so tiers read as columns instead of stacking. Accepted only if it adds at most one layer overall.
  if (doc.groups.size > 1 && N <= 2000) {
    const members = new Map<string, number[]>();
    for (let i = 0; i < N; i++) for (const g of groupPath(nodes[i].group)) { const m = members.get(g) ?? []; m.push(i); members.set(g, m); }
    const top = (i: number, parent: string | undefined) => { const p = groupPath(nodes[i].group); const k = parent ? p.indexOf(parent) + 1 : 0; return parent && k === 0 ? undefined : p[k]; };
    let maxL = 0;
    for (let i = 0; i < N; i++) maxL = Math.max(maxL, layer[i]);
    const budget = maxL + 1;
    const byParent = new Map<string | undefined, string[]>();
    for (const [id, g] of doc.groups) if (members.has(id)) { const k = byParent.get(g.parent) ?? []; k.push(id); byParent.set(g.parent, k); }
    for (const [parent, sibs] of byParent) {
      if (sibs.length < 2) continue;
      const fwd = new Map<string, number>();
      for (let e = 0; e < E; e++) {
        const a = top(du[e], parent), b = top(dv[e], parent);
        if (a && b && a !== b) fwd.set(a + '\0' + b, (fwd.get(a + '\0' + b) ?? 0) + 1);
      }
      for (const [k] of fwd) {
        const [A, B] = k.split('\0');
        if (fwd.has(B + '\0' + A)) continue;
        let lastA = -1, firstB = Infinity;
        for (const v of members.get(A)!) lastA = Math.max(lastA, layer[v]);
        for (const v of members.get(B)!) firstB = Math.min(firstB, layer[v]);
        if (firstB > lastA) continue;
        const next = Int32Array.from(layer);
        for (const v of members.get(B)!) next[v] = Math.max(next[v], lastA + 1);
        let mx = 0;
        for (const v of topo) { for (const e of preds[v]) next[v] = Math.max(next[v], next[du[e]] + 1); mx = Math.max(mx, next[v]); }
        if (mx <= budget) layer.set(next);
      }
    }
  }

  // consistent dimensions: box-like nodes in the same layer share their extent along the flow. In a column
  // (left-right flows) that is width, and equal widths always read well. In a row it is height, shared only
  // within about one line: a one-line card beside a card with a description keeps its own height (top-aligned
  // in the row, see cy below), rather than becoming a tall, mostly empty tile.
  {
    const SNAP = horiz ? Infinity : 20;
    const along = (i: number) => (horiz ? sizes[i].w : sizes[i].h);
    const byLayer = new Map<number, number[]>();
    for (let i = 0; i < N; i++) if (BOXY.has(nodes[i].shape) && !legend.has(nodes[i].id)) { const l = byLayer.get(layer[i]) ?? []; l.push(i); byLayer.set(layer[i], l); }
    for (const ids of byLayer.values()) {
      ids.sort((a, b) => along(b) - along(a) || a - b);
      for (let k = 0; k < ids.length;) {
        const top = along(ids[k]);
        let j = k;
        while (j < ids.length && top - along(ids[j]) <= SNAP) { if (horiz) sizes[ids[j]].w = top; else sizes[ids[j]].h = top; j++; }
        k = j;
      }
    }
  }

  // ---------- 3. layered graph with doubled ranks; label dummies on the middle rank ----------
  const kind: number[] = [], rnk: number[] = [], acr: number[] = [], alg: number[] = [], gpath: string[][] = [], edgeOf: number[] = [];
  for (let i = 0; i < N; i++) {
    kind.push(0); rnk.push(layer[i] * 2);
    acr.push(horiz ? sizes[i].h : sizes[i].w); alg.push(horiz ? sizes[i].w : sizes[i].h);
    gpath.push(groupPath(nodes[i].group)); edgeOf.push(-1);
  }
  const hasGroups = doc.groups.size > 0;
  const gspan = new Map<string, [number, number]>();
  if (hasGroups) for (let i = 0; i < N; i++) for (const g of gpath[i]) {
    const sp = gspan.get(g);
    gspan.set(g, sp ? [Math.min(sp[0], rnk[i]), Math.max(sp[1], rnk[i])] : [rnk[i], rnk[i]]);
  }
  /** groups of `p` whose rank span contains r (a prefix, since spans nest) */
  const within = (p: string[], r: number) => { let k = 0; while (k < p.length && gspan.get(p[k])![0] <= r && r <= gspan.get(p[k])![1]) k++; return k === p.length ? p : p.slice(0, k); };
  const up: number[][] = Array.from({ length: N }, () => []);
  const down: number[][] = Array.from({ length: N }, () => []);
  const chains: number[][] = [];
  for (let e = 0; e < E; e++) {
    const a = du[e], b = dv[e], r0 = rnk[a], r1 = rnk[b];
    const mid = r0 + ((r1 - r0) >> 1);
    const pa = gpath[a], pb = gpath[b];
    const dummyPath = (r: number): string[] => {
      if (!hasGroups) return pa;
      const qa = within(pa, r), qb = within(pb, r);
      if (!qa.length) return qb;
      if (!qb.length) return qa;
      let c = 0;
      while (c < qa.length && c < qb.length && qa[c] === qb[c]) c++;
      if (c === qa.length) return qa;
      if (c === qb.length) return qb;
      // diverging groups that both span r: leave the source in the first half, join the target in the second,
      // so the edge crosses each boundary once instead of detouring around both
      return r >= mid ? qb : qa;
    };
    const chain = [a];
    let prev = a;
    for (let r = r0 + 1; r < r1; r++) {
      const id = kind.length;
      const lab = labels[e] && r === mid ? labels[e]! : null;
      kind.push(lab ? 2 : 1); rnk.push(r);
      acr.push(lab ? (horiz ? lab.h : lab.w) + 8 : 0); alg.push(lab ? (horiz ? lab.w : lab.h) : 0);
      gpath.push(dummyPath(r)); edgeOf.push(e);
      up.push([prev]); down.push([]);
      down[prev].push(id);
      chain.push(id); prev = id;
    }
    down[prev].push(b); up[b].push(prev);
    chain.push(b);
    chains.push(chain);
  }
  // group borders: kind 3 (left) / 4 (right) on every rank a group spans
  const borderOf: (string | undefined)[] = new Array(kind.length).fill(undefined);
  const borders = new Map<string, Map<number, [number, number]>>();
  if (hasGroups) {
    for (const [g, [r0, r1]] of gspan) {
      const m = new Map<number, [number, number]>();
      const path = groupPath(g);
      for (let r = r0; r <= r1; r++) {
        const pair: number[] = [];
        for (const k of [3, 4]) {
          pair.push(kind.length);
          kind.push(k); rnk.push(r); acr.push(0); alg.push(0); gpath.push(path); edgeOf.push(-1); borderOf.push(g);
          up.push([]); down.push([]);
        }
        m.set(r, pair as [number, number]);
      }
      borders.set(g, m);
    }
  }
  const L = kind.length;
  let maxRank = 0;
  for (let i = 0; i < L; i++) maxRank = Math.max(maxRank, rnk[i]);
  const present = new Uint8Array(maxRank + 1);
  for (let i = 0; i < L; i++) if (kind[i] === 0 || kind[i] === 2 || rnk[i] % 2 === 0) present[rnk[i]] = 1;
  const isBorder = (v: number) => kind[v] >= 3;

  // ---------- 4. ordering ----------
  const pos = new Float64Array(L);
  const key = new Float64Array(L);
  const setPos = (layers: number[][]) => { for (const ly of layers) ly.forEach((v, i) => (pos[v] = i)); };

  let gkey: Map<string, number> | null = null;
  const clusterSort = (items: number[], depth: number): number[] => {
    // iterative colouring rejects this earlier; the guard is so a missed limit cannot overflow the stack
    if (depth > 48) throw new Error(`Group nesting is too deep to lay out (limit 32).`);
    if (!hasGroups) {
      // stable insertion sort: sweeps reorder little once they settle, so this is near linear
      for (let i = 1; i < items.length; i++) {
        const v = items[i], k = key[v];
        let j = i - 1;
        while (j >= 0 && key[items[j]] > k) { items[j + 1] = items[j]; j--; }
        items[j + 1] = v;
      }
      return items;
    }
    const units: { k: number; items: number[] }[] = [];
    const buckets = new Map<string, { sum: number; items: number[] }>();
    for (const v of items) {
      const g = gpath[v][depth];
      if (g === undefined) units.push({ k: key[v], items: [v] });
      else {
        let b = buckets.get(g);
        if (!b) { b = { sum: 0, items: [] }; buckets.set(g, b); }
        b.items.push(v);
      }
    }
    for (const [g, b] of buckets) {
      const inner = b.items.filter(v => !(isBorder(v) && borderOf[v] === g));
      const sorted = clusterSort(inner, depth + 1);
      const lb = b.items.find(v => kind[v] === 3 && borderOf[v] === g), rb = b.items.find(v => kind[v] === 4 && borderOf[v] === g);
      const ks = inner.length ? inner : b.items;
      let sum = 0;
      for (const v of ks) sum += key[v];
      const k = gkey ? gkey.get(g)! * items.length : sum / ks.length;
      units.push({ k, items: [...(lb !== undefined ? [lb] : []), ...sorted, ...(rb !== undefined ? [rb] : [])] });
    }
    units.sort((a, b) => a.k - b.k);
    return units.flatMap(u => u.items);
  };

  /** DFS order from the sources; with `rand`, roots and children are visited in a seeded random order */
  const dfsInit = (reverse: boolean, rand?: () => number): number[][] => {
    const layers: number[][] = Array.from({ length: maxRank + 1 }, () => []);
    const seen = new Uint8Array(L);
    const rk = rand ? Float64Array.from({ length: N }, () => rand()) : null;
    const roots = [...Array(N).keys()].sort((a, b) => rnk[a] - rnk[b] || (rk ? rk[a] - rk[b] : a - b));
    for (const r of roots) {
      if (seen[r]) continue;
      const stack = [r];
      while (stack.length) {
        const v = stack.pop()!;
        if (seen[v]) continue;
        seen[v] = 1; layers[rnk[v]].push(v);
        let d = down[v];
        if (rand && d.length > 1) {
          d = d.slice();
          for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = d[i]; d[i] = d[j]; d[j] = t; }
        }
        if (reverse) for (let i = 0; i < d.length; i++) { if (!seen[d[i]]) stack.push(d[i]); }
        else for (let i = d.length - 1; i >= 0; i--) if (!seen[d[i]]) stack.push(d[i]);
      }
    }
    if (hasGroups) {
      for (let v = 0; v < L; v++) if (isBorder(v)) layers[rnk[v]].push(v);
      setPos(layers);
      for (const ly of layers) { for (const v of ly) key[v] = pos[v]; ly.splice(0, ly.length, ...clusterSort([...ly], 0)); }
    }
    return layers;
  };

  const prevInit = (prev: Scene): number[][] => {
    const layers = dfsInit(false);
    setPos(layers);
    const pc = new Map<string, number>();
    for (const n of prev.nodes) pc.set(n.id, horiz ? n.y + n.h / 2 : n.x + n.w / 2);
    for (let r = 0; r <= maxRank; r++) {
      const ly = layers[r];
      ly.forEach((v, i) => {
        const p = kind[v] === 0 ? pc.get(nodes[v].id) : undefined;
        if (p !== undefined) key[v] = p;
        else if (up[v].length) key[v] = up[v].reduce((s, u) => s + key[u], 0) / up[v].length + 0.001 * i;
        else key[v] = (i / Math.max(1, ly.length)) * 1e6;
      });
      layers[r] = clusterSort([...ly], 0);
    }
    return layers;
  };

  const bit = new Int32Array(L + 2);
  const crossings = (layers: number[][]): number => countCrossings(layers, down, pos, bit);

  const meanPos = (nb: number[]) => { let s = 0; for (const u of nb) s += pos[u]; return s / nb.length; };
  const sweep = (layers: number[][], downward: boolean, local: boolean) => {
    checkBudget();
    const rs = downward ? [...Array(maxRank).keys()].map(i => i + 1) : [...Array(maxRank).keys()].reverse();
    for (const r of rs) {
      const ly = layers[r];
      let last = -1;
      for (const v of ly) {
        const nb = downward ? up[v] : down[v];
        if (nb.length) key[v] = meanPos(nb) + pos[v] * 1e-6;
        else key[v] = last + 1e-4;
        last = key[v];
      }
      layers[r] = clusterSort([...ly], 0);
      layers[r].forEach((v, i) => (pos[v] = i));
      if (local) transposeLayer(layers[r]);
    }
  };

  /** crossings with u before v minus crossings with v before u, over both neighbouring layers */
  const swapGain = (u: number, v: number): number => {
    let g = 0;
    const uu = up[u], vu = up[v], ud = down[u], vd = down[v];
    for (let i = 0; i < uu.length; i++) { const p = pos[uu[i]]; for (let j = 0; j < vu.length; j++) { const q = pos[vu[j]]; g += p > q ? 1 : p < q ? -1 : 0; } }
    for (let i = 0; i < ud.length; i++) { const p = pos[ud[i]]; for (let j = 0; j < vd.length; j++) { const q = pos[vd[j]]; g += p > q ? 1 : p < q ? -1 : 0; } }
    return g;
  };
  const samePath = (a: number, b: number) => { const pa = gpath[a], pb = gpath[b]; return pa.length === pb.length && pa.every((g, i) => g === pb[i]); };
  /** one pass of adjacent swaps over a layer (Gansner et al.'s transpose); true if anything moved */
  const swapPass = (ly: number[]): boolean => {
    let improved = false;
    for (let i = 0; i + 1 < ly.length; i++) {
      const u = ly[i], v = ly[i + 1];
      if (hasGroups && (isBorder(u) || isBorder(v) || !samePath(u, v))) continue;
      if (swapGain(u, v) > 0) { ly[i] = v; ly[i + 1] = u; pos[v] = i; pos[u] = i + 1; improved = true; }
    }
    return improved;
  };
  const transposeLayer = (ly: number[]) => { for (let pass = 0; pass < 4 && swapPass(ly); pass++); };
  const transpose = (layers: number[][]) => {
    checkBudget();
    for (let pass = 0; pass < 4; pass++) {
      let improved = false;
      for (const ly of layers) if (swapPass(ly)) improved = true;
      if (!improved) break;
    }
  };

  // local: transpose each layer right after sorting it (both sides), instead of a global transposition pass
  const optimize = (init: number[][], maxIter: number, local: boolean) => {
    const layers = init.map(l => [...l]);
    setPos(layers);
    let best = layers.map(l => [...l]), bestC = crossings(layers), stale = 0;
    for (let i = 0; i < maxIter && bestC > 0; i++) {
      checkBudget();
      sweep(layers, i % 2 === 0, local);
      if (!local) transpose(layers);
      const c = crossings(layers);
      if (c < bestC) { best = layers.map(l => [...l]); bestC = c; stale = 0; }
      else if (++stale >= 10) break;
    }
    return { layers: best, cross: bestC };
  };

  // Several deterministic runs; the fewest crossings wins (ties keep the earlier run). Work-bounded, not timed,
  // so the result never depends on the machine.
  let result: { layers: number[][]; cross: number };
  if (shared.order) result = { layers: shared.order.layers.map(l => [...l]), cross: shared.order.cross };
  else if (opts.prev) result = optimize(prevInit(opts.prev), 6, false);
  else {
    const small = L < 1000;
    result = optimize(dfsInit(false), 60, !small);
    const runs: [boolean, boolean][] = small ? [[true, false], [false, true]] : [];
    for (const [reverse, local] of runs) {
      if (!result.cross) break;
      const r2 = optimize(dfsInit(reverse), 60, local);
      if (r2.cross < result.cross) result = r2;
    }
    // smaller graphs: seeded random restarts, alternating classic and local sweeps. The count is set by graph
    // size, not time, so layouts are the same on every machine.
    let seed = 0x9e3779b9;
    const rand = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const restarts = Math.min(20, Math.floor(3000 / Math.max(1, L)));
    for (let k = 0; k < restarts && result.cross > 0; k++) {
      const r2 = optimize(dfsInit(false, rand), 60, k % 2 === 1);
      if (r2.cross < result.cross) result = r2;
    }
  }
  shared.order ??= { layers: result.layers.map(l => [...l]), cross: result.cross };
  if (shared.inspect) shared.graph = { rank: rnk.slice(), down: down.map(d => d.slice()), nodes: N };
  const layers = result.layers;
  setPos(layers);
  if (hasGroups) {
    // one global order for groups, so sibling groups never swap sides between layers
    const acc = new Map<string, [number, number]>();
    for (const ly of layers) ly.forEach(v => {
      if (isBorder(v)) return;
      for (const g of gpath[v]) { const a = acc.get(g) ?? [0, 0]; a[0] += pos[v] / Math.max(1, ly.length - 1); a[1]++; acc.set(g, a); }
    });
    gkey = new Map();
    // ties keep declaration order: a stable sort alone would keep each row's own order, and two groups with the
    // same mean position could then swap sides from one row to the next and overlap
    let gi = 0;
    for (const g of gspan.keys()) { const a = acc.get(g); gkey.set(g, (a ? a[0] / a[1] : 0.5) + gi++ * 1e-9); }
    for (let r = 0; r <= maxRank; r++) {
      for (const v of layers[r]) key[v] = pos[v];
      layers[r] = clusterSort([...layers[r]], 0);
    }
    gkey = null;
    setPos(layers);
  }

  // Nodes with no edges carry no ordering information, so they can land between connected neighbours and push
  // them apart. Within each group's row, move them after the connected nodes (same slots, so groups stay
  // contiguous); keep the move only if it adds no crossing.
  {
    const before = crossings(layers);
    const saved = layers.map(l => [...l]);
    let moved = false;
    for (const ly of layers) {
      const slots = new Map<string, number[]>();
      ly.forEach((v, i) => { if (kind[v] === 0) { const k = gpath[v].join('/'); const sl = slots.get(k) ?? []; sl.push(i); slots.set(k, sl); } });
      for (const sl of slots.values()) {
        const vs = sl.map(i => ly[i]);
        const lone = (v: number) => !up[v].length && !down[v].length;
        const next = [...vs.filter(v => !lone(v)), ...vs.filter(lone)];
        if (next.some((v, i) => v !== vs[i])) { moved = true; sl.forEach((i, j) => (ly[i] = next[j])); }
      }
    }
    if (moved) {
      setPos(layers);
      if (crossings(layers) > before) { layers.forEach((l, r) => l.splice(0, l.length, ...saved[r])); setPos(layers); }
    }
  }

  // ---------- 5. coordinates across ranks: per-layer exact QP via isotonic regression ----------
  const x = new Float64Array(L);
  const gapBetween = (a: number, b: number): number => {
    if (kind[a] === 3) return GROUP_PAD + (horiz ? GROUP_HEAD : 0) + (kind[b] === 4 ? 24 : 0);
    if (kind[b] === 4) return GROUP_PAD;
    if (kind[a] === 4 || kind[b] === 3) return nodeSep / 2 + (kind[a] === 0 ? loopExtra[a] : 0);
    if (kind[a] === 0 && kind[b] === 0 && legend.has(nodes[a].id) && legend.has(nodes[b].id)) return KEY_GAP; // legend keys sit close
    let g = kind[a] === 0 && kind[b] === 0 ? nodeSep : kind[a] === 1 || kind[b] === 1 ? EDGE_SEP : 20;
    if (kind[a] === 0) g += loopExtra[a];
    return g;
  };
  const offs: Float64Array[] = layers.map(ly => {
    const o = new Float64Array(ly.length);
    for (let i = 1; i < ly.length; i++) o[i] = o[i - 1] + (acr[ly[i - 1]] + acr[ly[i]]) / 2 + gapBetween(ly[i - 1], ly[i]);
    return o;
  });
  for (let r = 0; r <= maxRank; r++) layers[r].forEach((v, i) => (x[v] = offs[r][i]));
  const segW = (a: number, b: number) => (kind[a] !== 0 && kind[b] !== 0 ? 8 : kind[a] !== 0 || kind[b] !== 0 ? 2 : 1);
  let maxLen = 0;
  for (const ly of layers) maxLen = Math.max(maxLen, ly.length);
  const qt = new Float64Array(maxLen), qw = new Float64Array(maxLen), qy = new Float64Array(maxLen);
  /** delta(u→v) = desired x[v] - x[u] (port offsets); absent = 0 (centre alignment) */
  const runQP = (iters: number, delta?: Map<number, number>) => {
    for (let itr = 0; itr < iters; itr++) {
      checkBudget();
      const mode = itr % 3; // 0: from above, 1: from below, 2: both
      const downward = mode === 0 || (mode === 2 && itr % 2 === 0);
      for (let k = 0; k <= maxRank; k++) {
        const r = downward ? k : maxRank - k;
        const ly = layers[r], o = offs[r], n = ly.length;
        if (!n) continue;
        for (let i = 0; i < n; i++) {
          const v = ly[i];
          let sw = 0, sx = 0;
          if (kind[v] >= 3) {
            const m = borders.get(borderOf[v]!)!, side = kind[v] - 3;
            for (const rr of [r - 1, r + 1]) { const pr = m.get(rr); if (pr) { sw += 4; sx += 4 * x[pr[side]]; } }
            // hug the group's content: tight against the inner neighbour
            const nb = side === 0 ? ly[i + 1] : ly[i - 1];
            if (nb !== undefined) {
              const t = side === 0 ? x[nb] - (acr[nb] / 2 + gapBetween(v, nb)) : x[nb] + acr[nb] / 2 + gapBetween(nb, v);
              sw += 6; sx += 6 * t;
            }
            if (sw === 0) { qt[i] = x[v] - o[i]; qw[i] = 0.01; } else { qt[i] = sx / sw - o[i]; qw[i] = sw; }
            continue;
          }
          if (mode !== 1) for (const u of up[v]) { const ww = segW(u, v); sw += ww; sx += ww * (x[u] + (delta?.get(u * L + v) ?? 0)); }
          if (mode !== 0) for (const u of down[v]) { const ww = segW(u, v); sw += ww; sx += ww * (x[u] - (delta?.get(v * L + u) ?? 0)); }
          if (sw === 0) { qt[i] = x[v] - o[i]; qw[i] = 0.01; }
          else { qt[i] = sx / sw - o[i]; qw[i] = sw; }
        }
        pava(qt, qw, n, qy);
        for (let i = 0; i < n; i++) x[ly[i]] = qy[i] + o[i];
      }
    }
  };
  // Make every group a rectangle. Each group's left (right) borders become one variable; within-layer
  // separations become constraints; one topological pass pushes nodes right only as far as needed.
  const squareGroups = () => {
    if (!hasGroups) return;
    const rep = new Int32Array(L);
    for (let v = 0; v < L; v++) rep[v] = v;
    for (const m of borders.values()) {
      let l0 = -1, r0 = -1;
      for (const [lb, rb] of m.values()) { if (l0 < 0) { l0 = lb; r0 = rb; } rep[lb] = l0; rep[rb] = r0; }
    }
    const init = new Float64Array(L).fill(NaN);
    for (let v = 0; v < L; v++) {
      const r = rep[v], cur = init[r];
      init[r] = Number.isNaN(cur) ? x[v] : kind[v] === 3 ? Math.min(cur, x[v]) : kind[v] === 4 ? Math.max(cur, x[v]) : x[v];
    }
    const succ: number[][] = Array.from({ length: L }, () => []), wts: number[][] = Array.from({ length: L }, () => []);
    const indeg = new Int32Array(L);
    for (const ly of layers) for (let i = 0; i + 1 < ly.length; i++) {
      const a = ly[i], b = ly[i + 1];
      succ[rep[a]].push(rep[b]); wts[rep[a]].push((acr[a] + acr[b]) / 2 + gapBetween(a, b)); indeg[rep[b]]++;
    }
    const q: number[] = [];
    for (let v = 0; v < L; v++) if (rep[v] === v && indeg[v] === 0) q.push(v);
    const right = Float64Array.from(init);
    for (let h = 0; h < q.length; h++) {
      const a = q[h];
      for (let k = 0; k < succ[a].length; k++) {
        const b = succ[a][k];
        right[b] = Math.max(right[b], right[a] + wts[a][k]);
        if (--indeg[b] === 0) q.push(b);
      }
    }
    let reps = 0;
    for (let v = 0; v < L; v++) if (rep[v] === v) reps++;
    if (q.length < reps) return; // inconsistent group order (cycle): leave as is rather than break separation
    // mirror pass (push left), then average: both satisfy every constraint, so the mean does too
    const left = Float64Array.from(init);
    for (let h = q.length - 1; h >= 0; h--) {
      const a = q[h];
      for (let k = 0; k < succ[a].length; k++) left[a] = Math.min(left[a], left[succ[a][k]] - wts[a][k]);
    }
    for (let v = 0; v < L; v++) x[v] = (left[rep[v]] + right[rep[v]]) / 2;
  };
  // Block placement. (1) Between each pair of consecutive ranks pick a maximum-weight set of non-crossing
  // vertical alignments (group borders ≫ long-edge interiors ≫ edge ends ≫ node-node), via a weighted
  // increasing-subsequence DP. Aligned vertices form rigid blocks, so long edges are straight and group sides
  // are single lines. Non-crossing per rank pair makes the block "left-of" graph acyclic (as in Brandes–Köpf).
  // (2) Positions: projected fixed-point iteration: pull each block toward its neighbours, then project onto
  // the separation constraints with VPSC's satisfy (Dwyer, Marriott & Stuckey).
  const blk = new Int32Array(L).fill(-1);
  let NB = 0;
  const buildBlocks = (): boolean => {
    const alignDown = new Int32Array(L).fill(-1), alignUp = new Int32Array(L).fill(-1);
    const isD = (v: number) => kind[v] === 1 || kind[v] === 2;
    // per real node, its edges in layer order (for medians)
    const outE: number[][] = Array.from({ length: N }, () => []), inE: number[][] = Array.from({ length: N }, () => []);
    const direct = new Map<number, number>();
    chains.forEach((ch, e) => {
      outE[ch[0]].push(e); inE[ch[ch.length - 1]].push(e);
      if (ch.length === 2) direct.set(ch[0] * L + ch[1], e);
    });
    for (let v = 0; v < N; v++) {
      outE[v].sort((p, q) => pos[chains[p][1]] - pos[chains[q][1]]);
      inE[v].sort((p, q) => pos[chains[p][chains[p].length - 2]] - pos[chains[q][chains[q].length - 2]]);
    }
    // median bonus: the lower median wins ties for an even count (deterministic, like Brandes–Köpf's left pass)
    const med = (list: number[], e: number) => {
      const k = list.length;
      if (k < 2) return 1.5;
      return list[(k - 1) >> 1] === e ? 1.5 : list[k >> 1] === e ? 1 : 0;
    };
    const prevC = new Map<string, number>();
    if (opts.prev) for (const n of opts.prev.nodes) prevC.set(n.id, horiz ? n.y + n.h / 2 : n.x + n.w / 2);
    const nodeW = (e: number) => {
      const ch = chains[e], a = ch[0], b = ch[ch.length - 1];
      // chains first, then median neighbours (a parent centres over its middle child), then keep old alignments
      const pa = prevC.get(nodes[a].id), pb = prevC.get(nodes[b].id);
      const kept = pa !== undefined && pb !== undefined && Math.abs(pa - pb) < 1 ? 3 : 0;
      return 2 + (outE[a].length === 1 && inE[b].length === 1 ? 4 : 0) + med(outE[a], e) + med(inE[b], e) + kept;
    };
    const wt = (u: number, v: number) => {
      if (isD(u) && isD(v)) return 100;
      if (kind[u] >= 3 || kind[v] >= 3) return 0;
      if (!isD(u) && !isD(v)) { const e = direct.get(u * L + v); return e === undefined ? 0 : nodeW(e); }
      const e = edgeOf[isD(u) ? u : v], inner = chains[e].length - 2;
      return inner >= 2 ? 10 : nodeW(e); // long edge ends vs. short edges through one waypoint
    };
    for (let r = 0; r < maxRank; r++) {
      const cu: number[] = [], cv: number[] = [], cw: number[] = [];
      for (const u of layers[r]) for (const v of down[u]) if (rnk[v] === r + 1) { const w = wt(u, v); if (w > 0) { cu.push(u); cv.push(v); cw.push(w); } }
      for (const m of borders.values()) {
        const a = m.get(r), b = m.get(r + 1);
        if (a && b) { cu.push(a[0], a[1]); cv.push(b[0], b[1]); cw.push(1e6, 1e6); }
      }
      const n = cu.length;
      if (!n) continue;
      const idx = Array.from({ length: n }, (_, i) => i).sort((i, j) => pos[cu[i]] - pos[cu[j]] || pos[cv[j]] - pos[cv[i]]);
      const M = layers[r + 1].length;
      const fv = new Float64Array(M + 1), fi = new Int32Array(M + 1).fill(-1); // Fenwick: max dp over pos v < q
      const dp = new Float64Array(n), par = new Int32Array(n).fill(-1);
      for (const i of idx) {
        let best = 0, bi = -1;
        for (let q = pos[cv[i]]; q > 0; q -= q & -q) if (fv[q] > best) { best = fv[q]; bi = fi[q]; }
        dp[i] = best + cw[i]; par[i] = bi;
        for (let q = pos[cv[i]] + 1; q <= M; q += q & -q) if (dp[i] > fv[q]) { fv[q] = dp[i]; fi[q] = i; }
      }
      let bi = -1, best = 0;
      for (let q = M; q > 0; q -= q & -q) if (fv[q] > best) { best = fv[q]; bi = fi[q]; }
      for (let i = bi; i >= 0; i = par[i]) { alignDown[cu[i]] = cv[i]; alignUp[cv[i]] = cu[i]; }
    }
    NB = 0;
    blk.fill(-1);
    for (let r = 0; r <= maxRank; r++) for (const v of layers[r]) {
      if (alignUp[v] >= 0) continue;
      for (let w = v; w >= 0; w = alignDown[w]) blk[w] = NB;
      NB++;
    }
    return true;
  };
  const blockPlace = (iters: number, delta?: Map<number, number>): boolean => {
    if (!NB) buildBlocks();
    // constraints between blocks from layer adjacency
    const cl: number[] = [], cr: number[] = [], cg: number[] = [];
    const inBy: number[][] = Array.from({ length: NB }, () => []);
    const indeg = new Int32Array(NB), succ: number[][] = Array.from({ length: NB }, () => []);
    for (const ly of layers) for (let i = 0; i + 1 < ly.length; i++) {
      const a = ly[i], b = ly[i + 1];
      const c = cl.length;
      cl.push(blk[a]); cr.push(blk[b]); cg.push((acr[a] + acr[b]) / 2 + gapBetween(a, b));
      inBy[blk[b]].push(c); succ[blk[a]].push(blk[b]); indeg[blk[b]]++;
    }
    const order: number[] = [];
    for (let b = 0; b < NB; b++) if (!indeg[b]) order.push(b);
    for (let h = 0; h < order.length; h++) for (const t of succ[order[h]]) if (--indeg[t] === 0) order.push(t);
    if (order.length < NB) return false; // not acyclic: caller falls back
    const X = new Float64Array(NB), cnt = new Int32Array(NB);
    for (let v = 0; v < L; v++) { X[blk[v]] += x[v]; cnt[blk[v]]++; }
    for (let b = 0; b < NB; b++) X[b] /= Math.max(1, cnt[b]);
    // stability: nodes present in the previous scene are pulled toward their old across-position (up to a shift)
    let anchor: Float64Array | null = null;
    if (opts.prev) {
      const pc = new Map<string, number>();
      for (const n of opts.prev.nodes) pc.set(n.id, horiz ? n.y + n.h / 2 : n.x + n.w / 2);
      anchor = new Float64Array(N).fill(NaN);
      for (let v = 0; v < N; v++) { const p = pc.get(nodes[v].id); if (p !== undefined) anchor[v] = p; }
    }
    const sw = new Float64Array(NB), sx = new Float64Array(NB);
    const vb = new Int32Array(NB), off = new Float64Array(NB), bw = new Float64Array(NB), bwd = new Float64Array(NB);
    const mem: number[][] = new Array(NB), inC: number[][] = new Array(NB);
    for (let it = 0; it < iters; it++) {
      sw.fill(0); sx.fill(0);
      if (anchor) {
        let ds = 0, dn = 0;
        for (let v = 0; v < N; v++) if (!Number.isNaN(anchor[v])) { ds += x[v] - anchor[v]; dn++; }
        const shift = dn ? ds / dn : 0;
        for (let v = 0; v < N; v++) if (!Number.isNaN(anchor[v])) { sw[blk[v]] += 2; sx[blk[v]] += 2 * (anchor[v] + shift); }
      }
      for (let v = 0; v < L; v++) {
        const B = blk[v];
        if (kind[v] >= 3) {
          const ly = layers[rnk[v]], i = pos[v], side = kind[v] - 3;
          const nb = side === 0 ? ly[i + 1] : ly[i - 1];
          if (nb !== undefined) {
            const t = side === 0 ? x[nb] - (acr[nb] / 2 + gapBetween(v, nb)) : x[nb] + acr[nb] / 2 + gapBetween(nb, v);
            sw[B] += 6; sx[B] += 6 * t;
          }
          continue;
        }
        for (const u of up[v]) if (blk[u] !== B) { const w = segW(u, v); sw[B] += w; sx[B] += w * (x[u] + (delta?.get(u * L + v) ?? 0)); }
        for (const u of down[v]) if (blk[u] !== B) { const w = segW(u, v); sw[B] += w; sx[B] += w * (x[u] - (delta?.get(v * L + u) ?? 0)); }
      }
      // satisfy: process blocks left to right, merging with the most violated incoming constraint
      for (const b of order) {
        const w0 = sw[b] > 0 ? sw[b] : 0.01, d0 = sw[b] > 0 ? (sx[b] / sw[b] + X[b]) / 2 : X[b]; // damped target
        vb[b] = b; off[b] = 0; bw[b] = w0; bwd[b] = w0 * d0; mem[b] = [b]; inC[b] = inBy[b].slice();
        let cur = b;
        for (;;) {
          let mv = 1e-6, mc = -1;
          const list = inC[cur];
          for (let k = list.length - 1; k >= 0; k--) {
            const c = list[k], L0 = vb[cl[c]];
            if (L0 === cur) { list[k] = list[list.length - 1]; list.pop(); continue; }
            const viol = bwd[L0] / bw[L0] + off[cl[c]] + cg[c] - (bwd[cur] / bw[cur] + off[cr[c]]);
            if (viol > mv) { mv = viol; mc = c; }
          }
          if (mc < 0) break;
          // make the constraint tight; move the smaller block's members into the larger one
          const bl = vb[cl[mc]], sh = off[cr[mc]] - cg[mc] - off[cl[mc]];
          let into = cur, from = bl, d = sh;
          if (mem[bl].length > mem[cur].length) { into = bl; from = cur; d = -sh; }
          for (const y of mem[from]) { off[y] += d; vb[y] = into; mem[into].push(y); }
          bw[into] += bw[from]; bwd[into] += bwd[from] - d * bw[from];
          const A = inC[into], Bl = inC[from];
          if (A.length >= Bl.length) for (const c of Bl) A.push(c); else { for (const c of A) Bl.push(c); inC[into] = Bl; }
          mem[from] = []; inC[from] = [];
          cur = into;
        }
      }
      for (let b = 0; b < NB; b++) X[b] = bwd[vb[b]] / bw[vb[b]] + off[b];
      for (let v = 0; v < L; v++) x[v] = X[blk[v]];
    }
    return true;
  };
  runQP(L > 3000 ? 16 : 48);
  squareGroups();
  if (hasGroups) for (let k = 0; k < 3; k++) { runQP(8); squareGroups(); }
  const useBlocks = opts.placement !== 'qp' && blockPlace(L > 3000 ? 6 : 8);
  // Pack nodes with no edges against their left neighbour (nothing pulls them, so the solver can leave them far
  // out), then close each group's right edge onto its contents, innermost groups first. Only moves left, into
  // space that the row's own separation rules leave free, so nothing can overlap.
  {
    const lone = (v: number) => kind[v] === 0 && !up[v].length && !down[v].length;
    const minAfter = (ly: number[], i: number) => x[ly[i - 1]] + (acr[ly[i - 1]] + acr[ly[i]]) / 2 + gapBetween(ly[i - 1], ly[i]);
    let packed = false;
    for (const ly of layers) for (let i = 1; i < ly.length; i++) {
      const v = ly[i];
      if (lone(v) && x[v] > minAfter(ly, i) + 0.5) { x[v] = minAfter(ly, i); packed = true; }
    }
    if (packed && hasGroups) {
      const where = new Map<number, [number, number]>();
      layers.forEach((ly, r) => ly.forEach((v, i) => where.set(v, [r, i])));
      const depth = (g: string) => groupPath(g).length;
      for (const g of [...borders.keys()].sort((a, b) => depth(b) - depth(a))) {
        const rights = [...borders.get(g)!.values()].map(([, rb]) => rb);
        let need = -Infinity;
        for (const rb of rights) { const [r, i] = where.get(rb)!; if (i > 0) need = Math.max(need, minAfter(layers[r], i)); }
        if (need > -Infinity && need < x[rights[0]] - 0.5) for (const rb of rights) x[rb] = need;
      }
    }
  }
  let minX = Infinity;
  for (let i = 0; i < L; i++) minX = Math.min(minX, x[i] - acr[i] / 2);
  for (let i = 0; i < L; i++) x[i] = Math.round(x[i] - minX);

  // ---------- 6. waypoints and ports ----------
  // A waypoint is a chain element on a present rank; dummies on label-free middle ranks are transparent.
  const way = chains.map(ch => ch.filter(v => kind[v] !== 1 || present[rnk[v]]));
  const portOut = way.map(w => new Float64Array(w.length - 1));
  const portIn = way.map(w => new Float64Array(w.length - 1));
  const downSegs: [number, number][][] = Array.from({ length: N }, () => []);
  const upSegs: [number, number][][] = Array.from({ length: N }, () => []);
  way.forEach((w, e) => {
    for (let j = 0; j + 1 < w.length; j++) {
      if (kind[w[j]] === 0) downSegs[w[j]].push([e, j]);
      if (kind[w[j + 1]] === 0) upSegs[w[j + 1]].push([e, j]);
    }
  });
  // label dummies: snap onto the source or target port (whichever is reachable) to avoid S-shaped edges
  // Ports: per node side, keep edge order and spacing, but pull each port toward the other end when that end is
  // within reach (so the segment can be straight); others take their evenly spread slot. Isotonic regression
  // on (target - i·spacing) gives the exact optimum; clipping enforces the node's usable span.
  const pt = new Float64Array(64), pw = new Float64Array(64), pz = new Float64Array(64);
  const placeSide = (v: number, segs: [number, number][], isOut: boolean, other: (e: number, j: number) => number) => {
    const k = segs.length;
    if (!k) return;
    if (k > 48) checkBudget();
    const spacing = k > 1 ? Math.min(20, usable(v) / (k - 1)) : 0;
    const half = usable(v) / 2, lo = x[v] - half, hi = x[v] + half - (k - 1) * spacing;
    const T = k > 64 ? null : pt;
    segs.forEach(([e, j], i) => {
      const slot = x[v] + (i - (k - 1) / 2) * spacing;
      // reachable if the two ends' usable spans overlap; aim at the overlap point nearest the other end's port
      const ov = isOut ? way[e][j + 1] : way[e][j];
      const oh = kind[ov] === 0 ? usable(ov) / 2 : 0;
      const l = Math.max(x[v] - half, x[ov] - oh), h = Math.min(x[v] + half, x[ov] + oh);
      const reach = l <= h + 0.5;
      const o = Math.min(h, Math.max(l, other(e, j)));
      if (T) { T[i] = (reach ? o : slot) - i * spacing; pw[i] = reach ? 10 : 1; }
    });
    if (T) {
      pava(T, pw, k, pz);
      segs.forEach(([e, j], i) => {
        const px = Math.round(Math.min(hi, Math.max(lo, pz[i])) + i * spacing);
        if (isOut) portOut[e][j] = px; else portIn[e][j] = px;
      });
    } else segs.forEach(([e, j], i) => {
      const px = x[v] + (i - (k - 1) / 2) * spacing;
      if (isOut) portOut[e][j] = px; else portIn[e][j] = px;
    });
  };
  const assignPorts = () => {
    checkBudget();
    way.forEach((w, e) => {
      if ((e & 127) === 0) checkBudget();
      for (let j = 0; j + 1 < w.length; j++) { portOut[e][j] = x[w[j]]; portIn[e][j] = x[w[j + 1]]; }
    });
    for (let v = 0; v < N; v++) {
      if ((v & 63) === 0) checkBudget();
      for (const [segs, isOut] of [[downSegs[v], true], [upSegs[v], false]] as const) {
        segs.sort((p, q) => {
          const xp = isOut ? x[way[p[0]][p[1] + 1]] : x[way[p[0]][p[1]]];
          const xq = isOut ? x[way[q[0]][q[1] + 1]] : x[way[q[0]][q[1]]];
          return xp - xq || p[0] - q[0];
        });
      }
    }
    // out-sides toward the far end's centre, in-sides toward the actual out-ports, out-sides again toward in-ports
    for (const pass of [0, 1, 2]) for (let v = 0; v < N; v++) {
      if ((v & 63) === 0) checkBudget();
      if (pass === 1) placeSide(v, upSegs[v], false, (e, j) => portOut[e][j]);
      else placeSide(v, downSegs[v], true, (e, j) => pass === 0 ? x[way[e][j + 1]] : portIn[e][j]);
    }
  };
  const fits = (b: number, nx: number) => {
    const ly = layers[rnk[b]], i = pos[b];
    if (i > 0) { const l = ly[i - 1]; if (nx - x[l] < (acr[l] + acr[b]) / 2 + gapBetween(l, b)) return false; }
    if (i + 1 < ly.length) { const r = ly[i + 1]; if (x[r] - nx < (acr[r] + acr[b]) / 2 + gapBetween(b, r)) return false; }
    return true;
  };
  const snapLabels = () => {
    way.forEach((w, e) => {
      if ((e & 127) === 0) checkBudget();
      for (let j = 1; j + 1 < w.length; j++) {
        const b = w[j];
        if (kind[b] !== 2) continue;
        const cands = [portOut[e][j - 1], portIn[e][j]].map(Math.round).sort((p, q) => Math.abs(p - x[b]) - Math.abs(q - x[b]));
        for (const c of cands) if (fits(b, c)) { x[b] = c; break; }
      }
    });
  };
  const usable = (v: number) => {
    const sh = nodes[v].shape;
    return Math.max(0, acr[v] * (sh === 'diamond' || sh === 'circle' || sh === 'initial' || sh === 'final' ? 0.4 : 1) - 24);
  };
  assignPorts();
  snapLabels();
  assignPorts();
  // straighten: a segment that is its endpoints' only one on that side gets a shared x if spans overlap
  const span = (v: number): [number, number] => {
    if (kind[v] !== 0) return [x[v], x[v]];
    const sh = nodes[v].shape;
    const u = sh === 'diamond' || sh === 'circle' || sh === 'initial' || sh === 'final' ? usable(v) / 2 : acr[v] / 2 - 8;
    return [x[v] - u, x[v] + u];
  };
  const straighten = () => {
  checkBudget();
  way.forEach((w, e) => {
    if ((e & 127) === 0) checkBudget();
    for (let j = 0; j + 1 < w.length; j++) {
      const a = w[j], b = w[j + 1];
      const aOnly = kind[a] !== 0 || downSegs[a].length === 1;
      const bOnly = kind[b] !== 0 || upSegs[b].length === 1;
      const [a0, a1] = span(a), [b0, b1] = span(b);
      if (!aOnly || !bOnly) {
        // one free end: line it up with the fixed end's port if that port is inside its span
        if (bOnly && portOut[e][j] >= b0 && portOut[e][j] <= b1) portIn[e][j] = portOut[e][j];
        else if (aOnly && portIn[e][j] >= a0 && portIn[e][j] <= a1) portOut[e][j] = portIn[e][j];
        continue;
      }
      const lo = Math.max(a0, b0), hi = Math.min(a1, b1);
      if (lo <= hi) {
        const mid = Math.min(hi, Math.max(lo, (x[a] + x[b]) / 2));
        portOut[e][j] = portIn[e][j] = Math.round(mid);
      }
    }
  });

  };
  straighten();

  // second pass: align ports rather than centres, then redo ports
  if (L <= 3000) {
    const delta = new Map<number, number>();
    way.forEach((w, e) => {
      const ch = chains[e];
      let j = 0; // index of waypoint segment containing chain step k
      for (let k = 0; k + 1 < ch.length; k++) {
        const u = ch[k], v = ch[k + 1];
        if (w[j] !== u && w[j + 1] === u) j++;
        // a node with a single connection on a side aligns its centre, not a slid port (no staircases)
        const offU = kind[u] === 0 && downSegs[u].length > 1 ? portOut[e][j] - x[u] : 0;
        const offV = kind[v] === 0 && upSegs[v].length > 1 ? portIn[e][j] - x[v] : 0;
        delta.set(u * L + v, offU - offV);
      }
    });
    if (!useBlocks || !blockPlace(8, delta)) { runQP(24, delta); squareGroups(); }
    let mx = Infinity;
    for (let i = 0; i < L; i++) mx = Math.min(mx, x[i] - acr[i] / 2);
    for (let i = 0; i < L; i++) x[i] = Math.round(x[i] - mx);
    assignPorts(); snapLabels(); assignPorts(); straighten();
  }
  // straight runs for long edges: along each chain, intersect every waypoint's free interval (between its layer
  // neighbours) greedily; each maximal non-empty intersection becomes one straight run. Greedy interval
  // stabbing minimises the number of runs, i.e. jogs. Endpoints with a single edge on that side may slide
  // anywhere on the node; others are pinned to their port.
  const alignRuns = () => {
    const order = way.map((_, e) => e).filter(e => way[e].length > 2).sort((p, q) => way[q].length - way[p].length || p - q);
    for (const e of order) {
      const w = way[e], m = w.length, a = w[0], b = w[m - 1];
      const lo = new Float64Array(m), hi = new Float64Array(m);
      for (let k = 0; k < m; k++) {
        const v = w[k];
        if (k === 0 || k === m - 1) {
          const single = kind[v] === 0 && (k === 0 ? downSegs[a].length === 1 : upSegs[b].length === 1);
          const [s0, s1] = span(v);
          if (single) { lo[k] = s0; hi[k] = s1; continue; }
          // several edges on this side: the port may slide between its neighbours' ports (order kept)
          const segs = k === 0 ? downSegs[a] : upSegs[b], jj = k === 0 ? 0 : m - 2;
          const idx = segs.findIndex(([f, g]) => f === e && g === jj);
          const port = k === 0 ? portOut[e][0] : portIn[e][m - 2];
          const pp = (q: [number, number]) => (k === 0 ? portOut[q[0]][q[1]] : portIn[q[0]][q[1]]);
          lo[k] = idx > 0 ? Math.max(s0, pp(segs[idx - 1]) + 12) : s0;
          hi[k] = idx >= 0 && idx + 1 < segs.length ? Math.min(s1, pp(segs[idx + 1]) - 12) : s1;
          lo[k] = Math.min(lo[k], port); hi[k] = Math.max(hi[k], port);
          continue;
        }
        const ly = layers[rnk[v]], i = pos[v];
        lo[k] = i > 0 ? x[ly[i - 1]] + (acr[ly[i - 1]] + acr[v]) / 2 + gapBetween(ly[i - 1], v) : -Infinity;
        hi[k] = i + 1 < ly.length ? x[ly[i + 1]] - (acr[ly[i + 1]] + acr[v]) / 2 - gapBetween(v, ly[i + 1]) : Infinity;
        lo[k] = Math.min(lo[k], x[v]); hi[k] = Math.max(hi[k], x[v]);
      }
      let k0 = 0, L0 = lo[0], H0 = hi[0];
      const close = (k1: number) => { // pieces k0..k1-1
        let t: number;
        if (k0 === 0) t = Math.min(H0, Math.max(L0, portOut[e][0]));
        else if (k1 === m) t = Math.min(H0, Math.max(L0, portIn[e][m - 2]));
        else { let sx = 0; for (let k = k0; k < k1; k++) sx += x[w[k]]; t = Math.min(H0, Math.max(L0, sx / (k1 - k0))); }
        t = Math.round(t);
        for (let k = Math.max(1, k0); k < Math.min(k1, m - 1); k++) x[w[k]] = t;
      };
      for (let k = 1; k < m; k++) {
        const nl = Math.max(L0, lo[k]), nh = Math.min(H0, hi[k]);
        if (nl <= nh) { L0 = nl; H0 = nh; continue; }
        close(k); k0 = k; L0 = lo[k]; H0 = hi[k];
      }
      close(m);
      // transparent dummies (label-free middle ranks) follow their predecessor
      const ch = chains[e];
      for (let k = 1; k + 1 < ch.length; k++) if (kind[ch[k]] === 1 && !present[rnk[ch[k]]]) x[ch[k]] = x[ch[k - 1]];
    }
  };
  for (let it = 0; it < 2; it++) { checkBudget(); alignRuns(); assignPorts(); snapLabels(); assignPorts(); straighten(); }

  // align chains: an edge that is the only one on both its endpoints' facing sides gets both ends on one
  // line when the ranks have room (removes staircases left by group squaring). Process top-down so runs propagate.
  {
    const order = chains.map((_, e) => e).sort((p, q) => rnk[chains[p][0]] - rnk[chains[q][0]] || p - q);
    for (const e of order) {
      if ((e & 127) === 0) checkBudget();
      const ch = chains[e], a = ch[0], b = ch[ch.length - 1];
      if (kind[a] !== 0 || kind[b] !== 0 || downSegs[a].length !== 1 || upSegs[b].length !== 1) continue;
      if (Math.abs(x[a] - x[b]) < 0.5) continue;
      const tryMove = (vs: number[], t: number) => {
        if (!vs.every(v => fits(v, t))) return false;
        for (const v of vs) x[v] = t;
        return true;
      };
      const inner = ch.slice(1, -1);
      if (!tryMove([...inner, b], x[a])) tryMove([a, ...inner], x[b]);
    }
    assignPorts(); snapLabels(); assignPorts(); straighten();
  }
  // one-bend routes: when the far end lies clearly beside a node, leave (or enter) through that node's side and
  // turn once, instead of a two-bend Z. Only where nothing in the layer sits between the side and the turn.
  // 1 = leave the source's side; 2 = enter the target's side. dir = which side (+1 right / -1 left, pre-transform).
  const lr = new Int8Array(E), lrDir = new Int8Array(E);
  {
    const SIDE_CLEAR = 12;
    const sideFree = (v: number, dir: number, px: number) => {
      if (dir > 0 && loopExtra[v] > 0) return false; // self-loops use the right side
      const edgeX = x[v] + dir * acr[v] / 2;
      if ((px - edgeX) * dir < SIDE_CLEAR) return false;
      const ly = layers[rnk[v]], nb = ly[pos[v] + dir];
      return nb === undefined || (x[nb] - dir * acr[nb] / 2 - px) * dir > SIDE_CLEAR;
    };
    const cand: [number, number, number, number, number][] = []; // [e, mode, dir, node, dist]
    way.forEach((w, e) => {
      const a = w[0], b = w[w.length - 1];
      if (kind[a] !== 0 || kind[b] !== 0 || w.length > 3) return;
      const sh = (v: number) => nodes[v].shape;
      const opts: [number, number, number, number][] = [];
      const m = w.length, pIn = portIn[e][m - 2], pOut = portOut[e][0];
      // a waypoint in between (label row) must be able to sit on the vertical leg
      if (m === 3 && !fits(w[1], pIn) && !fits(w[1], pOut)) return;
      const dA = Math.sign(pIn - x[a]), dB = Math.sign(pOut - x[b]);
      if (dA && sh(a) !== 'text' && sideFree(a, dA, pIn) && (m === 2 || fits(w[1], pIn))) opts.push([1, dA, a, Math.abs(pIn - x[a])]);
      if (dB && sh(b) !== 'text' && sideFree(b, dB, pOut) && (m === 2 || fits(w[1], pOut))) opts.push([2, dB, b, Math.abs(pOut - x[b])]);
      if (!opts.length) return;
      // prefer the hub's side: fan-outs leave the source's side, fan-ins enter the target's side
      opts.sort((p, q) => (q[0] === 1 ? downSegs[a].length : upSegs[b].length) - (p[0] === 1 ? downSegs[a].length : upSegs[b].length) || p[0] - q[0]);
      cand.push([e, ...opts[0]] as [number, number, number, number, number]);
    });
    cand.sort((p, q) => q[4] - p[4] || p[0] - q[0]);
    const used = new Set<string>();
    for (const [e, mode, dir, v] of cand) {
      const key = v + ':' + dir;
      if (used.has(key)) continue;
      used.add(key);
      lr[e] = mode; lrDir[e] = dir;
      const w = way[e], m = w.length;
      if (mode === 1) downSegs[w[0]] = downSegs[w[0]].filter(([f]) => f !== e);
      else upSegs[w[m - 1]] = upSegs[w[m - 1]].filter(([f]) => f !== e);
    }
    if (cand.length) {
      assignPorts(); snapLabels(); assignPorts(); straighten();
      // the far port may have moved: keep each L only if its side is still clear
      way.forEach((w, e) => {
        if (!lr[e]) return;
        const m = w.length, a = w[0], b = w[m - 1];
        const px = lr[e] === 1 ? portIn[e][m - 2] : portOut[e][0];
        const ok = lr[e] === 1 ? sideFree(a, lrDir[e], px) && Math.sign(px - x[a]) === lrDir[e]
          : sideFree(b, lrDir[e], px) && Math.sign(px - x[b]) === lrDir[e];
        if (ok && m === 3 && (x[w[1]] === px || fits(w[1], px))) {
          x[w[1]] = px; // waypoint (label) rides on the vertical leg
          return;
        }
        if (lr[e] === 1) downSegs[a].push([e, 0]); else upSegs[b].push([e, m - 2]);
        lr[e] = 0;
        assignPorts(); straighten();
      });
    }
  }
  // kill small jogs by sliding one port, if it stays on the node and clear of sibling ports
  {
    const portsOn = (v: number, side: 'out' | 'in') =>
      (side === 'out' ? downSegs[v] : upSegs[v]).map(([e, j]) => (side === 'out' ? portOut[e][j] : portIn[e][j]));
    const canMove = (v: number, side: 'out' | 'in', from: number, to: number) => {
      if (kind[v] === 1) return fits(v, to); // dummies: only if the rank has room
      if (kind[v] !== 0) return false;
      const [lo, hi] = span(v);
      if (to < lo || to > hi) return false;
      let skipped = false;
      for (const p of portsOn(v, side)) {
        if (!skipped && p === from) { skipped = true; continue; }
        if (Math.abs(p - to) < 5 || (p - from) * (p - to) < 0) return false; // keep clearance and order
      }
      return true;
    };
    way.forEach((w, e) => {
      if (lr[e]) return;
      for (let j = 0; j + 1 < w.length; j++) {
        const x1 = portOut[e][j], x2 = portIn[e][j], d = Math.abs(x1 - x2);
        if (d < 0.5 || d > 14) continue;
        const b = w[j + 1], a = w[j];
        if (canMove(b, 'in', x2, x1)) {
          portIn[e][j] = x1;
          if (kind[b] === 1) { x[b] = x1; portOut[e][j + 1] = x1; }
        } else if (canMove(a, 'out', x1, x2)) {
          portOut[e][j] = x2;
          if (kind[a] === 1) { x[a] = x2; portIn[e][j - 1] = x2; }
        }
      }
    });
  }

  // ---------- 7. channel tracks ----------
  interface Jog { e: number; j: number; lo: number; hi: number; x1: number; x2: number; t: number }
  const jogs = new Map<number, Jog[]>();
  way.forEach((w, e) => {
    if (lr[e]) return;
    for (let j = 0; j + 1 < w.length; j++) {
      const x1 = portOut[e][j], x2 = portIn[e][j];
      if (Math.abs(x1 - x2) < 1) continue;
      const c = rnk[w[j]];
      if (!jogs.has(c)) jogs.set(c, []);
      jogs.get(c)!.push({ e, j, lo: Math.min(x1, x2), hi: Math.max(x1, x2), x1, x2, t: 0 });
    }
  });
  const tracks = new Map<number, number>();
  const jogOf = new Map<string, Jog>();
  for (const [c, list] of jogs) {
    const crossCost = (a: Jog, b: Jog) => {
      // crossings if a is above b
      let n = 0;
      if (a.x2 >= b.lo && a.x2 <= b.hi) n++; // a's down-leg passes b's row
      if (b.x1 >= a.lo && b.x1 <= a.hi) n++; // b's up-leg passes a's row
      return n;
    };
    list.sort((a, b) => {
      const ab = crossCost(a, b), ba = crossCost(b, a);
      if (ab !== ba) return ab - ba;
      return a.x1 - b.x1;
    });
    // the pairwise rule is not transitive: sift each jog to the slot with the fewest crossings in the channel
    if (list.length > 2) sift(list, crossCost, (a, b) => a.lo <= b.hi && b.lo <= a.hi, 4, checkBudget);
    let T = 0;
    for (let i = 0; i < list.length; i++) {
      let t = 0;
      for (let k = 0; k < i; k++) {
        const o = list[k];
        if (o.lo <= list[i].hi + TRACK_SEP && list[i].lo <= o.hi + TRACK_SEP) t = Math.max(t, o.t + 1);
      }
      list[i].t = t; T = Math.max(T, t + 1);
      jogOf.set(list[i].e + ':' + list[i].j, list[i]);
    }
    tracks.set(c, T);
  }

  // ---------- 8. positions along ranks ----------
  const bandTop = new Float64Array(maxRank + 1), bandH = new Float64Array(maxRank + 1);
  const chTop = new Float64Array(maxRank + 1), chH = new Float64Array(maxRank + 1);
  const chPadA = new Float64Array(maxRank + 1), chPadB = new Float64Array(maxRank + 1);
  for (let i = 0; i < L; i++) bandH[rnk[i]] = Math.max(bandH[rnk[i]], alg[i]);
  const headAtEnd = dir === 'up';
  const startPad = new Float64Array(maxRank + 1), endPad = new Float64Array(maxRank + 1);
  // Sibling groups share one header's worth of channel. Nested groups that start on the same rank stack.
  if (hasGroups) {
    const startLevels = new Float64Array(maxRank + 1), endLevels = new Float64Array(maxRank + 1);
    for (let i = 0; i < N; i++) {
      let s = 0, e = 0;
      const r = rnk[i];
      for (const g of gpath[i]) {
        const span = gspan.get(g);
        if (!span) continue;
        if (span[0] === r) s++;
        if (span[1] === r) e++;
      }
      if (s > startLevels[r]) startLevels[r] = s;
      if (e > endLevels[r]) endLevels[r] = e;
    }
    const head = !horiz && !headAtEnd ? GROUP_HEAD : 0;
    const tail = headAtEnd ? GROUP_HEAD : 0;
    for (let r = 0; r <= maxRank; r++) {
      if (startLevels[r]) startPad[r] = startLevels[r] * (GROUP_PAD + head);
      if (endLevels[r]) endPad[r] = endLevels[r] * (GROUP_PAD + tail);
    }
  }
  let cursor = 0;
  for (let r = 0; r <= maxRank; r++) {
    if (!present[r]) continue;
    bandTop[r] = cursor; cursor += bandH[r];
    let nxt = r + 1;
    while (nxt <= maxRank && !present[nxt]) nxt++;
    if (nxt > maxRank) break;
    let base = nxt - r >= 2 ? rankSep : Math.max(18, rankSep * 0.4);
    const T = tracks.get(r) ?? 0;
    // group padding sits inside the channel; connectors run in the free middle, clear of boundaries
    chPadA[r] = hasGroups ? endPad[r] : 0; chPadB[r] = hasGroups ? startPad[nxt] : 0;
    chTop[r] = cursor; chH[r] = Math.max(base, chPadA[r] + chPadB[r] + (T + 1) * TRACK_SEP);
    cursor += chH[r];
  }
  const alongExtent = cursor;
  // In a row (vertical flows), nodes line up on the edge that faces the previous rank: the top in a top-down
  // diagram, so cards of different heights share a top edge and incoming arrows end level. Columns in left-right
  // flows stay centred.
  const cy = (v: number) => bandTop[rnk[v]] + (!horiz && kind[v] === 0 ? alg[v] : bandH[rnk[v]]) / 2;
  const boundary = (v: number, px: number, side: 1 | -1) => {
    const c = cy(v);
    if (kind[v] !== 0) return c + side * bandH[rnk[v]] / 2;
    const half = alg[v] / 2, dx = Math.abs(px - x[v]) / (acr[v] / 2);
    const sh = nodes[v].shape;
    if (sh === 'diamond') return c + side * half * Math.max(0, 1 - dx);
    if (sh === 'circle' || sh === 'initial' || sh === 'final') return c + side * half * Math.sqrt(Math.max(0, 1 - dx * dx));
    return c + side * half;
  };

  // ---------- 9. assemble, transform to output space ----------
  const xform = (X: number, Y: number): [number, number] => {
    switch (dir) {
      case 'down': return [X, Y];
      case 'up': return [X, alongExtent - Y];
      case 'right': return [Y, X];
      case 'left': return [alongExtent - Y, X];
    }
  };
  const sceneNodes: SceneNode[] = nodes.map((n, i) => {
    const [cx, cyy] = xform(x[i], cy(i));
    const s: SceneNode = { id: n.id, x: cx - sizes[i].w / 2, y: cyy - sizes[i].h / 2, w: sizes[i].w, h: sizes[i].h, shape: n.shape, lines: sizes[i].lines };
    if (sizes[i].sub) s.sub = sizes[i].sub;
    if (n.style) s.style = n.style;
    if (legend.has(n.id)) s.style = { ...(n.style ?? {}), key: keyGlyph(n) };
    return s;
  });
  const simplify = (p: number[]): number[] => {
    const o: number[] = [];
    for (let i = 0; i < p.length; i += 2) {
      const X = p[i], Y = p[i + 1], n = o.length;
      if (n >= 2 && Math.abs(o[n - 2] - X) < 0.5 && Math.abs(o[n - 1] - Y) < 0.5) continue;
      if (n >= 4) {
        const ax = o[n - 4], ay = o[n - 3], bx = o[n - 2], by = o[n - 1];
        if ((Math.abs(ax - bx) < 0.5 && Math.abs(bx - X) < 0.5) || (Math.abs(ay - by) < 0.5 && Math.abs(by - Y) < 0.5)) { o[n - 2] = X; o[n - 1] = Y; continue; }
      }
      o.push(X, Y);
    }
    return o;
  };
  const sceneEdges: SceneEdge[] = [];
  edges.forEach((ed, e) => {
    const w = way[e];
    const p: number[] = [];
    const push = (X: number, Y: number) => { const [a, b] = xform(X, Y); p.push(a, b); };
    let lrLabel: SceneEdge['label'];
    if (lr[e]) {
      const m = w.length, a = w[0], b = w[m - 1];
      if (m === 3 && kind[w[1]] === 2) {
        const l = labels[e]!;
        const [lx, ly] = xform(x[w[1]], cy(w[1]));
        lrLabel = { x: lx - l.w / 2, y: ly - l.h / 2, w: l.w, h: l.h, lines: l.lines };
      }
      if (lr[e] === 1) {
        const px = portIn[e][m - 2];
        push(x[a] + lrDir[e] * acr[a] / 2, cy(a)); push(px, cy(a)); push(px, boundary(b, px, -1));
      } else {
        const px = portOut[e][0];
        push(px, boundary(a, px, 1)); push(px, cy(b)); push(x[b] + lrDir[e] * acr[b] / 2, cy(b));
      }
    }
    if (lr[e]) {
      let pts = simplify(p);
      if (rev[e]) { const r: number[] = []; for (let i = pts.length - 2; i >= 0; i -= 2) r.push(pts[i], pts[i + 1]); pts = r; }
      const se: SceneEdge = { id: ed.id, from: ed.from, to: ed.to, points: pts, line: ed.line, arrow: ed.arrow };
      if (ed.style) se.style = ed.style;
      if (lrLabel) se.label = lrLabel;
      sceneEdges.push(se);
      return;
    }
    push(portOut[e][0], boundary(w[0], portOut[e][0], 1));
    let label: SceneEdge['label'];
    for (let j = 0; j + 1 < w.length; j++) {
      const jg = jogOf.get(e + ':' + j);
      if (jg) {
        const c = rnk[w[j]], T = tracks.get(c)!;
        const free = chH[c] - chPadA[c] - chPadB[c];
        const Y = chTop[c] + chPadA[c] + (free * (jg.t + 1)) / (T + 1);
        push(portOut[e][j], Y); push(portIn[e][j], Y);
      }
      const b = w[j + 1];
      if (kind[b] !== 0) {
        push(x[b], bandTop[rnk[b]]); push(x[b], bandTop[rnk[b]] + bandH[rnk[b]]);
        if (kind[b] === 2) {
          const l = labels[e]!;
          const [lx, ly] = xform(x[b], cy(b));
          label = { x: lx - l.w / 2, y: ly - l.h / 2, w: l.w, h: l.h, lines: l.lines };
        }
      } else push(portIn[e][j], boundary(b, portIn[e][j], -1));
    }
    let pts = simplify(p);
    if (rev[e]) { const r: number[] = []; for (let i = pts.length - 2; i >= 0; i -= 2) r.push(pts[i], pts[i + 1]); pts = r; }
    const se: SceneEdge = { id: ed.id, from: ed.from, to: ed.to, points: pts, line: ed.line, arrow: ed.arrow };
    if (label) se.label = label;
    if (ed.style) se.style = ed.style;
    sceneEdges.push(se);
  });
  const byNode = new Map(sceneNodes.map(n => [n.id, n]));
  for (const ed of softEdges) {
    const a = byNode.get(ed.from), b = byNode.get(ed.to);
    if (!a || !b) continue;
    const points = ed.from === ed.to ? softLoop(a) : softRoute(a, b);
    const se: SceneEdge = { id: ed.id, from: ed.from, to: ed.to, points, line: ed.line, arrow: ed.arrow };
    if (ed.style) se.style = ed.style;
    if (ed.label) {
      const l = labelSize(ed.label);
      const mx = (points[0] + points[points.length - 2]) / 2, my = (points[1] + points[points.length - 1]) / 2;
      se.label = { x: mx - l.w / 2, y: my - l.h / 2, w: l.w, h: l.h, lines: l.lines };
    }
    sceneEdges.push(se);
  }
  loops.forEach((ed, k) => {
    const v = index.get(ed.from)!;
    const right = x[v] + acr[v] / 2, c = cy(v), d = Math.min(10, alg[v] / 4);
    const p: number[] = [];
    for (const [X, Y] of [[right, c - d], [right + 20, c - d], [right + 20, c + d], [right, c + d]]) p.push(...xform(X, Y));
    const se: SceneEdge = { id: ed.id, from: ed.from, to: ed.to, points: p, line: ed.line, arrow: ed.arrow };
    const l = loopLabels[k];
    if (l) {
      const [lx, ly] = xform(right + 26 + (horiz ? l.h : l.w) / 2, c);
      se.label = { x: lx - l.w / 2, y: ly - l.h / 2, w: l.w, h: l.h, lines: l.lines };
    }
    sceneEdges.push(se);
  });

  // ---------- 10. groups: across extent from borders, along extent from members ----------
  const groups: SceneGroup[] = [];
  if (hasGroups) {
    const depthOf = (g: string) => groupPath(g).length;
    const order = [...gspan.keys()].sort((a, b) => depthOf(b) - depthOf(a));
    const along = new Map<string, [number, number]>();
    const extend = (g: string, a0: number, a1: number) => {
      const c = along.get(g);
      along.set(g, c ? [Math.min(c[0], a0), Math.max(c[1], a1)] : [a0, a1]);
    };
    for (let i = 0; i < N; i++) {
      const g = nodes[i].group;
      if (g && gspan.has(g)) extend(g, cy(i) - alg[i] / 2, cy(i) + alg[i] / 2);
    }
    const rects = new Map<string, [number, number, number, number]>();
    for (const g of order) {
      const b = along.get(g);
      if (!b) continue;
      const a0 = b[0] - GROUP_PAD - (!horiz && !headAtEnd ? GROUP_HEAD : 0);
      const a1 = b[1] + GROUP_PAD + (headAtEnd ? GROUP_HEAD : 0);
      const parent = doc.groups.get(g)!.parent;
      if (parent && gspan.has(parent)) extend(parent, a0, a1);
      const [lb, rb] = borders.get(g)!.values().next().value!;
      const [p0x, p0y] = xform(x[lb], a0), [p1x, p1y] = xform(x[rb], a1);
      rects.set(g, [Math.min(p0x, p1x), Math.min(p0y, p1y), Math.max(p0x, p1x), Math.max(p0y, p1y)]);
    }
    for (const g of [...order].reverse()) {
      const b = rects.get(g);
      if (!b) continue;
      const gg = doc.groups.get(g)!;
      const sg: SceneGroup = { id: g, x: b[0], y: b[1], w: b[2] - b[0], h: b[3] - b[1], ...splitGroupLabel(gg.label), depth: depthOf(g) - 1 };
      if (gg.style) sg.style = gg.style;
      groups.push(sg);
    }
    fitGroupTitles(groups, sceneNodes);
  }

  // ---------- 11. normalise to margin ----------
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const ext = (a: number, b: number, c: number, d: number) => { x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, c); y1 = Math.max(y1, d); };
  for (const n of sceneNodes) ext(n.x, n.y, n.x + n.w, n.y + n.h);
  for (const g of groups) ext(g.x, g.y, g.x + g.w, g.y + g.h);
  for (const e of sceneEdges) {
    for (let i = 0; i < e.points.length; i += 2) ext(e.points[i], e.points[i + 1], e.points[i], e.points[i + 1]);
    if (e.label) ext(e.label.x, e.label.y, e.label.x + e.label.w, e.label.y + e.label.h);
  }
  if (!Number.isFinite(x0)) { x0 = y0 = 0; x1 = y1 = 0; }
  const dx = MARGIN - x0, dy = MARGIN - y0;
  const r1 = (v: number) => Math.round(v * 10) / 10;
  for (const n of sceneNodes) { n.x = r1(n.x + dx); n.y = r1(n.y + dy); }
  for (const g of groups) { g.x = r1(g.x + dx); g.y = r1(g.y + dy); g.w = r1(g.w); g.h = r1(g.h); }
  for (const e of sceneEdges) {
    for (let i = 0; i < e.points.length; i += 2) { e.points[i] = r1(e.points[i] + dx); e.points[i + 1] = r1(e.points[i + 1] + dy); }
    if (e.label) { e.label.x = r1(e.label.x + dx); e.label.y = r1(e.label.y + dy); }
  }
  const scene: Scene = {
    width: Math.ceil(x1 - x0 + 2 * MARGIN), height: Math.ceil(y1 - y0 + 2 * MARGIN), direction: dir,
    nodes: sceneNodes, edges: sceneEdges, groups,
    stats: { ms: Math.round((now() - t0) * 100) / 100, crossings: result.cross },
  };
  if (doc.meta.title) scene.title = doc.meta.title;
  if (doc.meta.theme) scene.theme = doc.meta.theme;
  return scene;
}
