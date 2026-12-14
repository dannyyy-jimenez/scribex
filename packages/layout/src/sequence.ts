// Sequence diagrams (`type: sequence`).
// - Participants are the nodes in declaration order and form columns.
// - The rows are the messages (edges, in declaration order) plus the sticky notes, each placed after the message
//   named in its `after`.
// - A dashed edge is a reply. A call that gets a reply draws an activation bar on the callee.
// - A self edge loops right.
// - Frames (groups with style.frame = loop/alt/opt/par/critical/break; else/and sections) box the messages tagged
//   `in=<frame>`.
// - A group of participants gets a dashed box behind their columns.
// The output is a normal Scene, so the SVG, web and Excalidraw renderers need no special mode:
// - header nodes, activation-bar nodes (style.activation) and note nodes;
// - lifeline edges (style.lifeline) and message edges;
// - groups for participant boxes and frames (style.frame).
import { coding } from '@scribex/core';
import type { Doc, Edge, Node } from '@scribex/core';
import { nodeSize, noteSize as noteBoxSize } from './layered.ts';
import { splitGroupLabel, textWidth, wrap } from './measure.ts';
import type { LayoutOptions, Scene, SceneEdge, SceneGroup, SceneNode } from './types.ts';

const MARGIN = 32, COL_GAP = 48, ROW = 34, LABEL_SIZE = 11, LABEL_LH = 14, LABEL_PX = 6, LABEL_PY = 3;
const SELF_W = 32, SELF_H = 20, GROUP_PAD = 16, GROUP_HEAD = 28;
const FRAME_HEAD = 30, FRAME_DIVIDER = 26, FRAME_PAD_B = 10, FRAME_PADX = 28, BAR_W = 10;
const SECTION = new Set(['else', 'and']);
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function labelBox(text: string) {
  const lines = wrap(text, 180, LABEL_SIZE);
  let tw = 0;
  for (const l of lines) tw = Math.max(tw, textWidth(l, LABEL_SIZE));
  return { w: Math.ceil(tw + 2 * LABEL_PX), h: lines.length * LABEL_LH + 2 * LABEL_PY, lines };
}
const isNote = (n: Node) => n.shape === 'note' && !!n.style?.pin;

type Row = { kind: 'msg'; e: Edge; k: number } | { kind: 'note'; n: Node };

export function layoutSequence(doc: Doc, opts: LayoutOptions = {}): Scene {
  const t0 = now();
  // a code diagram puts its consumers first and marks them, and prefixes bound messages with their ref
  const code = coding(doc);
  const ordered = code ? code.participants.map(id => doc.nodes.get(id)!) : [...doc.nodes.values()].filter(n => !isNote(n));
  const parts = ordered.map(n => code?.consumers.includes(n.id)
    ? { ...n, label: n.label.split('|')[0].trim() + ' | Consumer' + (n.label.includes('|') ? ' · ' + n.label.split('|').slice(1).join('|').trim() : '') }
    // code it does not change: grey and dashed, so what changes stands out
    : code?.unchanged.includes(n.id) ? { ...n, style: { ...n.style, role: 'external', dashed: 'true', unchanged: 'true' } }
    : n);
  const col = new Map(parts.map((n, i) => [n.id, i]));
  const sizes = parts.map(n => nodeSize(n, opts.wrapWidth ?? 160));
  const msgs = [...doc.edges.values()].filter(e => col.has(e.from) && col.has(e.to));
  const labels = msgs.map(e => {
    const text = [code?.refs.get(e.id) ?? e.style?.step, e.label].filter(Boolean).join(' · ');
    return text ? labelBox(text) : null;
  });
  const notes = [...doc.nodes.values()].filter(n => isNote(n) && n.style!.pin!.split(',').some(t => col.has(t.trim())));
  const noteSize = new Map(notes.map(n => [n.id, noteBoxSize(n.label)]));
  const targetsOf = (n: Node) => n.style!.pin!.split(',').map(t => col.get(t.trim())).filter((i): i is number => i !== undefined);

  // ---- rows: messages in order, each followed by the notes placed after it ----
  const after = new Map<string | undefined, Node[]>();
  for (const n of notes) {
    const k = n.style?.after && doc.edges.has(n.style.after) ? n.style.after : undefined;
    after.set(k, [...(after.get(k) ?? []), n]);
  }
  const rows: Row[] = (after.get(undefined) ?? []).map(n => ({ kind: 'note' as const, n }));
  msgs.forEach((e, k) => { rows.push({ kind: 'msg', e, k }); for (const n of after.get(e.id) ?? []) rows.push({ kind: 'note', n }); });

  // ---- columns: neighbours clear each other, message labels fit between endpoints, self loops fit ----
  const P = parts.length;
  const cx = new Float64Array(P);
  const gap = new Float64Array(Math.max(0, P - 1));
  for (let i = 0; i + 1 < P; i++) gap[i] = (sizes[i].w + sizes[i + 1].w) / 2 + COL_GAP;
  const need = (lo: number, hi: number, w: number) => {
    let have = 0;
    for (let i = lo; i < hi; i++) have += gap[i];
    if (have < w) for (let i = lo; i < hi; i++) gap[i] += (w - have) / (hi - lo);
  };
  msgs.forEach((e, k) => {
    const a = col.get(e.from)!, b = col.get(e.to)!, l = labels[k];
    if (a === b) { if (a + 1 < P) gap[a] = Math.max(gap[a], SELF_W + 12 + (l ? l.w + 8 : 0) + sizes[a + 1].w / 2); return; }
    need(Math.min(a, b), Math.max(a, b), (l ? l.w : 0) + 40);
  });
  for (const n of notes) { const t = targetsOf(n); if (t.length > 1) need(Math.min(...t), Math.max(...t), noteSize.get(n.id)!.w - 40); }
  const grouped = parts.some(n => n.group && doc.groups.has(n.group) && !doc.groups.get(n.group)!.style?.frame);
  const top = MARGIN + (grouped ? GROUP_HEAD : 0);
  cx[0] = MARGIN + (grouped ? GROUP_PAD : 0) + (sizes[0]?.w ?? 0) / 2;
  for (let i = 1; i < P; i++) cx[i] = cx[i - 1] + gap[i - 1];
  if (grouped) for (let i = 1; i < P; i++) if (parts[i].group !== parts[i - 1].group) for (let j = i; j < P; j++) cx[j] += 2 * GROUP_PAD;
  const headH = Math.max(0, ...sizes.map(s => s.h));
  const nodes: SceneNode[] = parts.map((n, i) => ({
    id: n.id, x: cx[i] - sizes[i].w / 2, y: top + (headH - sizes[i].h) / 2, w: sizes[i].w, h: sizes[i].h,
    shape: n.shape, lines: sizes[i].lines, ...(sizes[i].sub ? { sub: sizes[i].sub } : {}), ...(n.style ? { style: n.style } : {}),
  }));

  // ---- frames: chain of frame ids (outermost first) for each row ----
  const frameOf = (id?: string) => (id && doc.groups.get(id)?.style?.frame ? id : undefined);
  const chainOf = (fid?: string): string[] => {
    const out: string[] = [];
    const seen = new Set<string>();
    let cur = fid;
    while (cur && frameOf(cur) && !seen.has(cur)) {
      seen.add(cur);
      out.push(cur);
      cur = frameOf(doc.groups.get(cur)!.parent);
    }
    return out.reverse();
  };
  const kindOf = (fid: string) => doc.groups.get(fid)!.style!.frame!;
  const fStart = new Map<string, number>(), fEnd = new Map<string, number>();
  const fLo = new Map<string, number>(), fHi = new Map<string, number>();
  const widen = (chain: string[], lo: number, hi: number) => {
    for (const f of chain) { fLo.set(f, Math.min(fLo.get(f) ?? Infinity, lo)); fHi.set(f, Math.max(fHi.get(f) ?? -Infinity, hi)); }
  };

  // ---- vertical pass: y of every row ----
  let y = top + headH + 24;
  let open: string[] = [];
  const rowY: number[] = [];
  const rowChain: string[][] = [];
  const noteBox = new Map<string, { x: number; y: number; w: number; h: number }>();
  for (const r of rows) {
    // a note keeps the frame it was written in, so a note after a closing brace is not pulled inside
    const chain = r.kind === 'msg' ? chainOf(frameOf(r.e.style?.in)) : chainOf(frameOf(r.n.style?.in));
    let i = 0;
    while (i < open.length && i < chain.length && open[i] === chain[i]) i++;
    for (let j = open.length - 1; j >= i; j--) { fEnd.set(open[j], y); if (!SECTION.has(kindOf(open[j]))) y += FRAME_PAD_B; }
    for (let j = i; j < chain.length; j++) { fStart.set(chain[j], y); y += SECTION.has(kindOf(chain[j])) ? FRAME_DIVIDER : FRAME_HEAD; }
    open = chain; rowChain.push(chain);
    if (r.kind === 'msg') {
      const l = labels[r.k], a = col.get(r.e.from)!, b = col.get(r.e.to)!;
      if (a === b) {
        const y0 = y + (l ? 0 : 4);
        rowY.push(y0);
        widen(chain, cx[a], cx[a] + SELF_W + (l ? 8 + l.w : 0));
        y = y0 + SELF_H + ROW - 6;
      } else {
        const ly = l ? y + l.h + 4 : y + 8;
        rowY.push(ly);
        widen(chain, Math.min(cx[a], cx[b]), Math.max(cx[a], cx[b]));
        y = ly + ROW - 8;
      }
    } else {
      const s = noteSize.get(r.n.id)!, t = targetsOf(r.n), side = r.n.style?.side;
      let x: number, w = s.w;
      if (side === 'right') x = cx[t[0]] + 12;
      else if (side === 'left') x = cx[t[0]] - 12 - w;
      else {
        const lo = cx[Math.min(...t)], hi = cx[Math.max(...t)];
        w = Math.max(w, hi - lo + 48);
        x = (lo + hi) / 2 - w / 2;
      }
      noteBox.set(r.n.id, { x, y: y + 2, w, h: s.h });
      rowY.push(y + 2);
      widen(chain, x, x + w);
      y += s.h + 14;
    }
  }
  for (let j = open.length - 1; j >= 0; j--) { fEnd.set(open[j], y); if (!SECTION.has(kindOf(open[j]))) y += FRAME_PAD_B; }
  const bottom = y + 8;

  // ---- activation bars: a call opens a bar on the callee, the matching reply closes it ----
  interface Bar { p: number; caller: number; y0: number; y1: number; depth: number }
  const bars: Bar[] = [];
  const stacks: Bar[][] = parts.map(() => []);
  // Alternative branches (else / and) each start from the activation state at the owning frame's entry.
  const snaps = new Map<string, Bar[][]>();
  let prev: string[] = [];
  rows.forEach((r, i) => {
    const chain = rowChain[i];
    for (let j = 0; j < chain.length; j++) {
      const f = chain[j];
      if (prev[j] === f) continue;
      if (!SECTION.has(kindOf(f))) { snaps.set(f, stacks.map(st => [...st])); continue; }
      const owner = chain[j - 1], snap = owner && snaps.get(owner);
      if (!snap) continue;
      const y0 = fStart.get(f)!;
      stacks.forEach((st, p) => {
        st.length = 0; // calls left unanswered in the previous branch draw no bar, like any unanswered call
        for (const b of snap[p]) st.push(b.y1 === b.y1 ? { ...b, y0, y1: NaN } : b); // closed in the previous branch: reopen
      });
    }
    prev = chain;
    if (r.kind !== 'msg') return;
    const a = col.get(r.e.from)!, b = col.get(r.e.to)!;
    if (a === b) return;
    if (r.e.line === 'dashed') {
      const st = stacks[a];
      for (let k = st.length - 1; k >= 0; k--) if (st[k].caller === b) { st[k].y1 = rowY[i]; bars.push(st[k]); st.splice(k, 1); break; }
    } else stacks[b].push({ p: b, caller: a, y0: rowY[i], y1: NaN, depth: stacks[b].length });
  });
  const offset = (p: number, yy: number) => {
    let o = 0;
    for (const b of bars) if (b.p === p && b.y0 <= yy + 0.5 && b.y1 >= yy - 0.5) o = Math.max(o, BAR_W / 2 + 4 * b.depth);
    return o;
  };

  // ---- message and note geometry ----
  const edges: SceneEdge[] = [];
  // A message that skips a participant would put a centred label on that participant's lifeline, which reads
  // as if the message stopped there. Centre it in the first gap from the sender that fits it instead.
  const spanLabelX = (a: number, b: number, w: number) => {
    const mid = (cx[a] + cx[b]) / 2;
    const lo = Math.min(a, b), hi = Math.max(a, b);
    if (hi - lo < 2 || !cx.slice(lo + 1, hi).some(x => Math.abs(x - mid) < w / 2 + 6)) return mid - w / 2;
    const dir = Math.sign(b - a);
    for (let i = a; i !== b; i += dir) {
      const x0 = Math.min(cx[i], cx[i + dir]), x1 = Math.max(cx[i], cx[i + dir]);
      if (x1 - x0 >= w + 16) return (x0 + x1) / 2 - w / 2;
    }
    return mid - w / 2;
  };
  const noteNodes: SceneNode[] = [];
  rows.forEach((r, i) => {
    if (r.kind === 'note') {
      const b = noteBox.get(r.n.id)!, s = noteSize.get(r.n.id)!;
      noteNodes.push({ id: r.n.id, ...b, shape: 'note', lines: s.lines, style: { ...r.n.style } });
      return;
    }
    const e = r.e, l = labels[r.k], a = col.get(e.from)!, b = col.get(e.to)!, yy = rowY[i];
    const base = { id: e.id, from: e.from, to: e.to, line: e.line, arrow: e.arrow, ...(e.style ? { style: e.style } : {}) };
    if (a === b) {
      const x = cx[a] + offset(a, yy);
      edges.push({ ...base, points: [x, yy, x + SELF_W, yy, x + SELF_W, yy + SELF_H, x, yy + SELF_H],
        ...(l ? { label: { x: x + SELF_W + 8, y: yy + SELF_H / 2 - l.h / 2, w: l.w, h: l.h, lines: l.lines } } : {}) });
      return;
    }
    const dir = Math.sign(cx[b] - cx[a]);
    const x0 = cx[a] + dir * offset(a, yy), x1 = cx[b] - dir * offset(b, yy);
    edges.push({ ...base, points: [x0, yy, x1, yy],
      ...(l ? { label: { x: spanLabelX(a, b, l.w), y: yy - l.h - 4, w: l.w, h: l.h, lines: l.lines } } : {}) });
  });
  const barNodes: SceneNode[] = bars.map((b, k) => ({
    id: `act:${parts[b.p].id}:${k}`, x: cx[b.p] - BAR_W / 2 + 4 * b.depth, y: b.y0 - 4, w: BAR_W, h: b.y1 - b.y0 + 8,
    shape: 'box', lines: [], style: { activation: '1', ...(parts[b.p].style?.role ? { role: parts[b.p].style!.role } : {}) },
  }));

  const lifelines: SceneEdge[] = parts.map((n, i) => ({
    id: `life:${n.id}`, from: n.id, to: n.id, points: [cx[i], nodes[i].y + nodes[i].h, cx[i], bottom], line: 'dashed', arrow: 'none', style: { lifeline: '1' },
  }));

  // ---- participant boxes (groups without a frame kind) ----
  const groups: SceneGroup[] = [];
  for (const g of doc.groups.values()) {
    if (g.style?.frame) continue;
    const inG = (gid?: string) => { for (let c = gid; c; c = doc.groups.get(c)?.parent) if (c === g.id) return true; return false; };
    const idx = parts.map((n, i) => (inG(n.group) ? i : -1)).filter(i => i >= 0);
    if (!idx.length) continue;
    let depth = 0;
    for (let c = g.parent; c; c = doc.groups.get(c)?.parent) depth++;
    const x0 = Math.min(...idx.map(i => nodes[i].x)) - GROUP_PAD + depth * 6, x1 = Math.max(...idx.map(i => nodes[i].x + nodes[i].w)) + GROUP_PAD - depth * 6;
    groups.push({ id: g.id, x: x0, y: MARGIN + depth * 6, w: x1 - x0, h: bottom + 8 - MARGIN - depth * 12, ...splitGroupLabel(g.label), depth, ...(g.style ? { style: g.style } : {}) });
  }

  // ---- frame boxes: innermost first so parents enclose children; sections take their owner's box ----
  const box = new Map<string, [number, number]>();
  const framed = [...fStart.keys()].filter(f => !SECTION.has(kindOf(f)));
  const depthOf = (f: string) => chainOf(f).filter(c => !SECTION.has(kindOf(c))).length;
  const owner = (f: string) => { let c = f; while (SECTION.has(kindOf(c))) c = frameOf(doc.groups.get(c)!.parent) ?? c; return c; };
  for (const f of [...framed].sort((a, b) => depthOf(b) - depthOf(a))) {
    let x0 = (fLo.get(f) ?? cx[0]) - FRAME_PADX, x1 = (fHi.get(f) ?? cx[0]) + FRAME_PADX;
    for (const c of framed) {
      const pf = frameOf(doc.groups.get(c)!.parent);
      if (c === f || !pf || owner(pf) !== f || !box.has(c)) continue;
      const [c0, c1] = box.get(c)!; x0 = Math.min(x0, c0 - 10); x1 = Math.max(x1, c1 + 10);
    }
    const g = doc.groups.get(f)!;
    const headW = textWidth(kindOf(f), LABEL_SIZE, true) + 24 + (g.label && g.label !== f ? textWidth(`[${g.label}]`, LABEL_SIZE) + 16 : 0);
    if (x1 - x0 < headW) x1 = x0 + headW;
    box.set(f, [x0, x1]);
  }
  for (const f of fStart.keys()) {
    const [x0, x1] = box.get(owner(f)) ?? [cx[0] - FRAME_PADX, cx[0] + FRAME_PADX];
    const g = doc.groups.get(f)!, sec = SECTION.has(kindOf(f));
    const y0 = fStart.get(f)!, y1 = fEnd.get(f) ?? bottom;
    groups.push({ id: f, x: x0, y: y0, w: x1 - x0, h: y1 - y0, label: g.label === f ? '' : g.label, depth: depthOf(f) + (sec ? 1 : 0), style: { ...g.style } });
  }

  const scene: Scene = {
    width: 0, height: Math.ceil(bottom + 8 + MARGIN), direction: 'down',
    ...(doc.meta.title ? { title: doc.meta.title } : {}), ...(doc.meta.theme ? { theme: doc.meta.theme } : {}),
    nodes: [...nodes, ...barNodes, ...noteNodes], edges: [...lifelines, ...edges], groups,
    stats: { ms: 0, crossings: 0 },
  };
  // fit the canvas: notes left of the first column or frames can stick out
  let minX = Infinity, maxX = -Infinity;
  for (const n of scene.nodes) { minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x + n.w); }
  for (const g of groups) { minX = Math.min(minX, g.x); maxX = Math.max(maxX, g.x + g.w); }
  for (const e of edges) if (e.label) maxX = Math.max(maxX, e.label.x + e.label.w);
  const dx = Number.isFinite(minX) && minX < MARGIN ? MARGIN - minX : 0;
  if (dx) {
    for (const n of scene.nodes) n.x += dx;
    for (const g of groups) g.x += dx;
    for (const e of scene.edges) { for (let i = 0; i < e.points.length; i += 2) e.points[i] += dx; if (e.label) e.label.x += dx; }
  }
  scene.width = Math.ceil((Number.isFinite(maxX) ? maxX : 0) + dx + MARGIN);
  if (code?.steps.length) contractPanel(scene, code);
  scene.stats.ms = Math.round((now() - t0) * 100) / 100;
  return scene;
}

// The contract panel beside a code diagram: the files it touches, then one row per bound message with its
// signature, where it lives, its variables, type notes and tests. Rows share the message's ref.
const PANEL_W = 360;
function contractPanel(scene: Scene, code: NonNullable<ReturnType<typeof coding>>) {
  const rows = code.steps.map(st => ({
    ref: st.ref, edge: st.edge,
    signature: st.signature ? wrap(st.signature, PANEL_W, 14, true) : [],
    code: st.file ? [st.file + (st.method ? ' · ' + st.method : ''), ...(st.vars.length ? ['Variables · ' + st.vars.join(', ')] : [])].flatMap(t => wrap(t, PANEL_W, 12)) : [],
    types: st.types ? wrap(st.types, PANEL_W, 12) : [],
    tests: st.tests ? wrap(st.tests, PANEL_W, 12) : [],
  }));
  const indent = rows.reduce((x, r) => Math.max(x, 28 + Math.ceil(textWidth(r.ref, 14, true))), 68);
  // must match contractTable in render-svg, which draws exactly these lines
  let width = PANEL_W + indent + 16, height = 44 + (code.files.length ? 18 + code.files.length * 21 : 0) + 60;
  for (const f of code.files) width = Math.max(width, indent + 16 + Math.ceil(textWidth(f.path, 12)));
  for (const r of rows) height += 30 + 20 * r.signature.length + 17 * (r.code.length + r.types.length + r.tests.length) + (r.tests.length ? 6 : 0);
  scene.contracts = { x: scene.width, y: MARGIN, width, height, indent, files: code.files, rows };
  scene.width += width + MARGIN;
  scene.height = Math.max(scene.height, MARGIN + height + MARGIN);
}
