import type { Scene } from './types.ts';

export interface Quality {
  nodes: number;
  edges: number;
  /** pairs of overlapping node boxes (must be 0) */
  nodeOverlaps: number;
  /** proper crossings between segments of different edges */
  crossings: number;
  /** edge segments passing through a node that is not their endpoint */
  edgeThroughNode: number;
  /** edge labels overlapping nodes or other labels */
  labelOverlaps: number;
  /** group boxes containing a non-member node, or intersecting a non-nested group */
  groupViolations: number;
  bends: number;
  /** total edge length / (edges × mean node size): lower is tighter */
  edgeLength: number;
  /** drawing area / sum of node areas: lower is denser (≥1) */
  areaRatio: number;
  aspect: number;
  /** 0..100, higher is better (weights in the penalty below) */
  score: number;
}

type Seg = [number, number, number, number, number]; // x1 y1 x2 y2 edgeIndex

function segs(scene: Scene): Seg[] {
  const out: Seg[] = [];
  scene.edges.forEach((e, k) => {
    for (let i = 0; i + 3 < e.points.length; i += 2) out.push([e.points[i], e.points[i + 1], e.points[i + 2], e.points[i + 3], k]);
  });
  return out;
}

function orient(ax: number, ay: number, bx: number, by: number, cx: number, cy: number) {
  const v = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  return Math.abs(v) < 1e-9 ? 0 : v > 0 ? 1 : -1;
}
function properCross(a: Seg, b: Seg): boolean {
  const o1 = orient(a[0], a[1], a[2], a[3], b[0], b[1]), o2 = orient(a[0], a[1], a[2], a[3], b[2], b[3]);
  const o3 = orient(b[0], b[1], b[2], b[3], a[0], a[1]), o4 = orient(b[0], b[1], b[2], b[3], a[2], a[3]);
  return o1 * o2 < 0 && o3 * o4 < 0;
}
function segHitsRect(s: Seg, x0: number, y0: number, x1: number, y1: number): boolean {
  // Liang–Barsky clip against the shrunken rect
  let t0 = 0, t1 = 1;
  const dx = s[2] - s[0], dy = s[3] - s[1];
  const p = [-dx, dx, -dy, dy], q = [s[0] - x0, x1 - s[0], s[1] - y0, y1 - s[1]];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return false; continue; }
    const r = q[i] / p[i];
    if (p[i] < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
    else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return t1 - t0 > 1e-6;
}
const rectsOverlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a, pad = 0) =>
  a.x < b.x + b.w - pad && b.x < a.x + a.w - pad && a.y < b.y + b.h - pad && b.y < a.y + a.h - pad;

export function quality(input: Scene, membership?: Map<string, string[]>): Quality {
  // sequence lifelines are guides, not connectors
  // sequence lifelines are guides and activation bars sit on them; neither is a connector or a component
  const guide = input.edges.some(e => e.style?.lifeline || e.style?.pinline) || input.nodes.some(n => n.style?.activation);
  const scene = guide ? { ...input, edges: input.edges.filter(e => !e.style?.lifeline && !e.style?.pinline), nodes: input.nodes.filter(n => !n.style?.activation) } : input;
  // Heatmap row and column titles are captions, not measurements. Count the cells.
  // Chart series, rules, notes and the grid are layers over one plot; bars and stat cards are the marks that must not touch.
  const nodes = scene.nodes.some(n => n.cell) ? scene.nodes.filter(n => n.cell)
    : scene.nodes.filter(n => !n.plot || n.plot.kind === 'bar' || n.plot.kind === 'stat');
  const { edges } = scene;
  let nodeOverlaps = 0;
  // Containers intentionally include their descendants. Sectors share a centre.
  const byX = nodes.filter(n => !n.mark?.branch && !n.mark?.sector).sort((a, b) => a.x - b.x);
  for (let i = 0; i < byX.length; i++)
    for (let j = i + 1; j < byX.length && byX[j].x < byX[i].x + byX[i].w; j++)
      if (rectsOverlap(byX[i], byX[j], 1)) {
        const a = byX[i], b = byX[j];
        if (a.mark?.kind === 'pack' && b.mark?.kind === 'pack' &&
          Math.hypot(a.x - b.x + (a.w - b.w) / 2, a.y - b.y + (a.h - b.h) / 2) >= (a.w + b.w) / 2 - 1e-6) continue;
        nodeOverlaps++;
      }

  const S = segs(scene);
  const sorted = [...S].sort((a, b) => Math.min(a[0], a[2]) - Math.min(b[0], b[2]));
  let crossings = 0;
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i], ax1 = Math.max(a[0], a[2]);
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j];
      if (Math.min(b[0], b[2]) > ax1) break;
      if (a[4] !== b[4] && properCross(a, b)) crossings++;
    }
  }

  let edgeThroughNode = 0;
  // Prefix maxima account for wide nodes starting well before the segment.
  let right = -Infinity;
  const reach = byX.map(n => right = Math.max(right, n.x + n.w));
  for (const s of S) {
    const e = edges[s[4]];
    const lo = Math.min(s[0], s[2]), hi = Math.max(s[0], s[2]);
    let start = 0, end = byX.length;
    while (start < end) {
      const mid = (start + end) >>> 1;
      if (reach[mid] < lo) start = mid + 1;
      else end = mid;
    }
    const top = Math.min(s[1], s[3]), bottom = Math.max(s[1], s[3]);
    for (let i = start; i < byX.length; i++) {
      const n = byX[i];
      if (n.x > hi) break;
      if (n.x + n.w < lo || n.y > bottom || n.y + n.h < top || n.id === e.from || n.id === e.to) continue;
      if (segHitsRect(s, n.x + 2, n.y + 2, n.x + n.w - 2, n.y + n.h - 2)) edgeThroughNode++;
    }
  }

  let labelOverlaps = 0;
  const labels = edges.filter(e => e.label).map(e => e.label!);
  for (let i = 0; i < labels.length; i++) {
    for (const n of nodes) if (rectsOverlap(labels[i], n, 1)) labelOverlaps++;
    for (let j = i + 1; j < labels.length; j++) if (rectsOverlap(labels[i], labels[j], 1)) labelOverlaps++;
  }

  let groupViolations = 0;
  if (membership) {
    // membership: node id -> its group path (outermost first)
    // sequence frames box messages, not nodes; sticky notes are placed by their own rules
    const gs = scene.groups.filter(g => !g.style?.frame);
    for (const g of gs) for (const n of nodes) {
      if (n.style?.pin) continue;
      const inG = (membership.get(n.id) ?? []).includes(g.id);
      if (!inG && rectsOverlap(g, n, 1)) groupViolations++;
    }
    const paths = new Map<string, Set<string>>();
    for (const p of membership.values()) for (let i = 0; i < p.length; i++) {
      if (!paths.has(p[i])) paths.set(p[i], new Set());
      for (let j = 0; j < i; j++) paths.get(p[i])!.add(p[j]); // ancestors
    }
    for (let i = 0; i < gs.length; i++) for (let j = i + 1; j < gs.length; j++) {
      const a = gs[i], b = gs[j];
      const nested = paths.get(a.id)?.has(b.id) || paths.get(b.id)?.has(a.id);
      if (!nested && rectsOverlap(a, b, 1)) groupViolations++;
    }
  }

  let bends = 0, length = 0;
  for (const e of edges) {
    const p = e.points;
    bends += Math.max(0, p.length / 2 - 2);
    for (let i = 0; i + 3 < p.length; i += 2) length += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
  }
  let nodeArea = 0, meanSize = 0;
  for (const n of nodes) { nodeArea += n.w * n.h; meanSize += (n.w + n.h) / 2; }
  meanSize = nodes.length ? meanSize / nodes.length : 1;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of nodes) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x + n.w); y1 = Math.max(y1, n.y + n.h); }
  for (const s of S) { x0 = Math.min(x0, s[0], s[2]); x1 = Math.max(x1, s[0], s[2]); y0 = Math.min(y0, s[1], s[3]); y1 = Math.max(y1, s[1], s[3]); }
  const W = Math.max(1, x1 - x0), H = Math.max(1, y1 - y0);
  const edgeLength = edges.length ? length / (edges.length * meanSize) : 0;
  const areaRatio = nodeArea ? (W * H) / nodeArea : 1;
  const aspect = Math.max(W, H) / Math.min(W, H);
  const E = Math.max(1, edges.length);

  // Score: hard defects dominate, then readability. Every term saturates, so large graphs stay comparable
  // instead of all hitting 0. Per-edge normalisation keeps sizes comparable.
  const sat = (v: number) => 1 - Math.exp(-v);
  // sequence diagrams: geometry is fixed by order (long messages and tall canvases are inherent), so only
  // defects and crossings count
  const seq = input.edges.some(e => e.style?.lifeline);
  const penalty = seq ? 35 * sat((nodeOverlaps * 3 + edgeThroughNode + labelOverlaps + groupViolations * 2) / Math.max(1, nodes.length) * 4) + 30 * sat(crossings / E) :
    35 * sat((nodeOverlaps * 3 + edgeThroughNode + labelOverlaps + groupViolations * 2) / Math.max(1, nodes.length) * 4) +
    30 * sat(crossings / E) +
    15 * sat(bends / E / 2) +
    10 * sat(Math.max(0, edgeLength - 1) / 2) +
    5 * sat(Math.max(0, Math.log2(areaRatio) - 1.5) / 2) +
    5 * sat(Math.max(0, aspect - 2.5) / 3);
  const score = Math.max(0, Math.round((100 - penalty) * 10) / 10);
  // Notes are commentary, like heatmap row titles: report the components (or the cells), not the captions.
  // A chart counts its data marks: series, bars and cards, not the grid, rules or notes.
  const counted = scene.nodes.some(n => n.plot)
    ? scene.nodes.filter(n => n.plot && ['line', 'step', 'bar', 'stat'].includes(n.plot.kind)).length
    : nodes.filter(n => n.shape !== 'note').length;
  return { nodes: counted, edges: edges.length, nodeOverlaps, crossings, edgeThroughNode, labelOverlaps, groupViolations, bends, edgeLength: +edgeLength.toFixed(3), areaRatio: +areaRatio.toFixed(2), aspect: +aspect.toFixed(2), score };
}

/** Mean displacement of surviving nodes between two scenes (layout stability across an edit). */
export function displacement(a: Scene, b: Scene): number {
  const m = new Map(a.nodes.map(n => [n.id, n]));
  let s = 0, k = 0;
  for (const n of b.nodes) {
    const o = m.get(n.id);
    if (!o) continue;
    s += Math.hypot(n.x + n.w / 2 - (o.x + o.w / 2), n.y + n.h / 2 - (o.y + o.h / 2));
    k++;
  }
  return k ? s / k : 0;
}

/** node id -> group path, for quality()'s group checks */
export function membershipOf(doc: { nodes: Map<string, { group?: string }>; groups: Map<string, { parent?: string }> }): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const [id, n] of doc.nodes) {
    const p: string[] = [];
    const seen = new Set<string>();
    for (let g = n.group; g && doc.groups.has(g) && !seen.has(g); g = doc.groups.get(g)!.parent) { seen.add(g); p.unshift(g); }
    m.set(id, p);
  }
  return m;
}
