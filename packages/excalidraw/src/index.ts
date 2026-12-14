import type { Scene, SceneEdge, SceneGroup, SceneNode } from '@scribex/layout';
import { THEMES, TITLE_H, focusSets, roleOf } from '@scribex/render-svg';

/**
 * Scene → Excalidraw file (native, editable elements) following docs/DESIGN.md: roughness 0, solid fills,
 * Helvetica, thin consistent strokes, rounded rectangles for components, dashed rectangles for boundaries,
 * elbow arrows bound to their shapes, semantic role colours. Geometry is dgm's layout, unchanged.
 */
export interface ExcalidrawFile {
  type: 'excalidraw';
  version: 2;
  source: string;
  elements: Record<string, unknown>[];
  appState: Record<string, unknown>;
  files: Record<string, never>;
}

const HELVETICA = 2;
const STROKE = 1;
const TITLE_SIZE = 16, SUB_SIZE = 13, LABEL_SIZE = 12, GROUP_SIZE = 13;
const LINE_HEIGHT = 1.25;

/** stable 31-bit seed from a string (Excalidraw uses seeds for its renderer) */
const seedOf = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 1) || 1; };

export function toExcalidraw(input: Scene, opts: { theme?: 'light' | 'dark' } = {}): ExcalidrawFile {
  // leave room for the title above the drawing, as the SVG renderer does
  const scene = input.title ? shift(input, TITLE_H) : input;
  const theme = THEMES[opts.theme ?? (scene.theme === 'dark' ? 'dark' : 'light')];
  const els: Record<string, unknown>[] = [];
  // focus: everything outside the focused set is drawn faded, as in the SVG
  const focus = focusSets(scene);
  let fade = 1;
  const faded = (kind: 'nodes' | 'edges' | 'groups', id: string) => { fade = focus && !focus[kind].has(id) ? 0.28 : 1; };
  const base = (id: string, type: string, x: number, y: number, w: number, h: number, extra: Record<string, unknown>) => {
    const el: Record<string, unknown> = {
      id, type, x, y, width: w, height: h, angle: 0,
      strokeColor: theme.text, backgroundColor: 'transparent', fillStyle: 'solid',
      strokeWidth: STROKE, strokeStyle: 'solid', roughness: 0, opacity: 100,
      groupIds: [], frameId: null, roundness: null, seed: seedOf(id), version: 1, versionNonce: seedOf(id + '#'),
      isDeleted: false, boundElements: [], updated: 1, link: null, locked: false,
      ...extra,
    };
    if (fade < 1) el.opacity = Math.round((el.opacity as number) * fade);
    els.push(el);
    return el;
  };
  const text = (id: string, s: string, x: number, y: number, w: number, size: number, color: string, extra: Record<string, unknown> = {}) => {
    const lines = s.split('\n').length;
    return base(id, 'text', x, y, w, lines * size * LINE_HEIGHT, {
      strokeColor: color, text: s, originalText: s, fontSize: size, fontFamily: HELVETICA,
      textAlign: 'center', verticalAlign: 'middle', containerId: null, autoResize: true, lineHeight: LINE_HEIGHT,
      ...extra,
    });
  };

  // groups first (drawn underneath), outermost first; sequence frames are drawn over the messages, later
  const frames = scene.groups.filter(g => g.style?.frame);
  for (const g of [...scene.groups].filter(g => !g.style?.frame).sort((a, b) => a.depth - b.depth)) {
    faded('groups', g.id);
    const c = theme.roles[roleOf(g.style)], hl = !!g.style?.highlight;
    base(`g:${g.id}`, 'rectangle', g.x, g.y, g.w, g.h, {
      strokeColor: c.stroke, backgroundColor: c.fill, strokeStyle: hl ? 'solid' : 'dashed', strokeWidth: hl ? 2 : STROKE,
      roundness: { type: 3 }, opacity: hl ? 75 : 60,
    });
    const gl = g.desc ? `${g.label}  ${g.desc}` : g.label;
    text(`g:${g.id}:label`, gl, g.x + 14, g.y + 8, Math.max(40, gl.length * GROUP_SIZE * 0.6), GROUP_SIZE,
      roleOf(g.style) === 'external' ? theme.groupText : c.stroke, { textAlign: 'left', verticalAlign: 'top' });
  }
  fade = 1;

  // lifelines sit under the participants' activation bars
  for (const e of scene.edges) if (e.style?.lifeline) { faded('edges', e.id); edge(e); }
  fade = 1;

  const shapeEl = new Map<string, Record<string, unknown>>();
  const nodeById = new Map<string, SceneNode>();
  for (const n of scene.nodes) {
    nodeById.set(n.id, n);
    faded('nodes', n.id);
    const role = roleOf(n.style, n.shape);
    const id = `n:${n.id}`;
    const note = n.shape === 'note';
    const c = note ? theme.note : theme.roles[role];
    const title = n.lines.join('\n');
    if (n.style?.activation) {
      shapeEl.set(n.id, base(id, 'rectangle', n.x, n.y, n.w, n.h, { strokeColor: c.stroke, backgroundColor: c.fill, strokeWidth: 1, roundness: { type: 3 } }));
      continue;
    }
    if (n.shape === 'text') { text(id, title, n.x, n.y, n.w, TITLE_SIZE, theme.text); continue; }
    if (n.shape === 'initial' || n.shape === 'final') {
      const ring = n.shape === 'final';
      const el = base(id, 'ellipse', n.x, n.y, n.w, n.h, { strokeColor: theme.text, backgroundColor: ring ? 'transparent' : theme.text, strokeWidth: ring ? 1.5 : 1 });
      shapeEl.set(n.id, el);
      if (ring) base(`${id}:dot`, 'ellipse', n.x + 5, n.y + 5, n.w - 10, n.h - 10, { strokeColor: theme.text, backgroundColor: theme.text, groupIds: [`${id}:grp`] }), (el.groupIds = [`${id}:grp`]);
      continue;
    }
    const type = n.shape === 'diamond' ? 'diamond' : n.shape === 'circle' ? 'ellipse' : 'rectangle';
    const el = base(id, type, n.x, n.y, n.w, n.h, {
      strokeColor: c.stroke, backgroundColor: c.fill, strokeWidth: n.style?.highlight ? 2.5 : STROKE,
      roundness: note ? null : type === 'rectangle' ? { type: 3 } : type === 'diamond' ? { type: 2 } : null,
    });
    shapeEl.set(n.id, el);
    const sub = n.sub?.join('\n');
    if (!sub) {
      // bound text: double-clicking the shape edits its label
      const t = text(`${id}:text`, title, n.x, n.y + n.h / 2 - (n.lines.length * TITLE_SIZE * LINE_HEIGHT) / 2, n.w, TITLE_SIZE, theme.text, { containerId: id });
      (el.boundElements as unknown[]).push({ id: t.id, type: 'text' });
    } else {
      // Excalidraw text has one style per element: title and description are separate texts grouped with the shape
      const gid = `${id}:group`;
      el.groupIds = [gid];
      const th = n.lines.length * TITLE_SIZE * LINE_HEIGHT, sh = n.sub!.length * SUB_SIZE * LINE_HEIGHT, gap = 4;
      const top = n.y + (n.h - th - gap - sh) / 2;
      text(`${id}:title`, title, n.x + 8, top, n.w - 16, TITLE_SIZE, theme.text, { groupIds: [gid] });
      text(`${id}:sub`, sub, n.x + 8, top + th + gap, n.w - 16, SUB_SIZE, theme.sub, { groupIds: [gid] });
    }
  }

  for (const e of scene.edges) if (!e.style?.lifeline) { faded('edges', e.id); edge(e); }
  fade = 1;
  for (const g of frames) frame(g);
  function frame(g: SceneGroup) {
    const kind = g.style!.frame!, cond = g.label ? `[${g.label}]` : '';
    const gid = `f:${g.id}:group`;
    if (kind === 'else' || kind === 'and') {
      base(`f:${g.id}`, 'line', g.x, g.y + 4, g.w, 0, { strokeColor: theme.frame.stroke, strokeStyle: 'dashed', strokeWidth: 1, points: [[0, 0], [g.w, 0]], groupIds: [gid] });
      if (cond) text(`f:${g.id}:label`, cond, g.x + 12, g.y + 9, Math.max(30, cond.length * 6.5), 11, theme.labelText, { textAlign: 'left', verticalAlign: 'top', groupIds: [gid] });
      return;
    }
    const tw = Math.round(kind.length * 6.6 + 18);
    base(`f:${g.id}`, 'rectangle', g.x, g.y, g.w, g.h, { strokeColor: theme.frame.stroke, strokeWidth: 1, roundness: { type: 3 }, groupIds: [gid] });
    base(`f:${g.id}:tab`, 'rectangle', g.x, g.y, tw, 20, { strokeColor: theme.frame.stroke, backgroundColor: theme.frame.fill, strokeWidth: 1, groupIds: [gid] });
    text(`f:${g.id}:kind`, kind, g.x + 8, g.y + 3, tw - 10, 11, theme.text, { textAlign: 'left', verticalAlign: 'top', groupIds: [gid] });
    if (cond) text(`f:${g.id}:label`, cond, g.x + tw + 8, g.y + 3, Math.max(30, cond.length * 6.5), 11, theme.labelText, { textAlign: 'left', verticalAlign: 'top', groupIds: [gid] });
  }
  function edge(e: SceneEdge) {
    if (e.style?.pinline) {
      const p = e.points, pts: [number, number][] = [];
      for (let i = 0; i < p.length; i += 2) pts.push([p[i] - p[0], p[i + 1] - p[1]]);
      base(`e:${e.id}`, 'line', p[0], p[1], 0, 0, { strokeColor: theme.note.stroke, strokeStyle: 'dotted', strokeWidth: 1.25, points: pts });
      return;
    }
    if (e.style?.lifeline) {
      const p = e.points;
      base(`e:${e.id}`, 'line', p[0], p[1], 0, p[p.length - 1] - p[1], {
        strokeColor: theme.sub, strokeStyle: 'dashed', strokeWidth: 1, opacity: 40, points: [[0, 0], [0, p[p.length - 1] - p[1]]],
      });
      return;
    }
    const role = roleOf(e.style), hl = !!e.style?.highlight;
    const color = hl ? theme.text : role === 'external' ? theme.edge : theme.roles[role].stroke;
    const p = e.points, x0 = p[0], y0 = p[1];
    const pts: [number, number][] = [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < p.length; i += 2) {
      pts.push([p[i] - x0, p[i + 1] - y0]);
      minX = Math.min(minX, p[i]); maxX = Math.max(maxX, p[i]); minY = Math.min(minY, p[i + 1]); maxY = Math.max(maxY, p[i + 1]);
    }
    const id = `e:${e.id}`;
    const bind = (nodeId: string, px: number, py: number) => {
      const n = nodeById.get(nodeId), s = shapeEl.get(nodeId);
      if (!n || !s) return null;
      (s.boundElements as unknown[]).push({ id, type: 'arrow' });
      const fx = Math.min(1, Math.max(0, (px - n.x) / n.w)), fy = Math.min(1, Math.max(0, (py - n.y) / n.h));
      return { elementId: `n:${nodeId}`, focus: 0, gap: 1, fixedPoint: [fx, fy] };
    };
    const n = p.length;
    const el = base(id, 'arrow', x0, y0, maxX - minX, maxY - minY, {
      strokeColor: color, strokeStyle: e.line === 'dashed' || role === 'error' ? 'dashed' : 'solid',
      strokeWidth: hl ? 2.5 : e.line === 'thick' ? 2 : STROKE, roundness: null,
      points: pts, lastCommittedPoint: null,
      startBinding: bind(e.from, p[0], p[1]), endBinding: bind(e.to, p[n - 2], p[n - 1]),
      startArrowhead: e.arrow === 'both' ? 'triangle' : null,
      endArrowhead: e.arrow === 'none' ? null : 'triangle',
      elbowed: true, fixedSegments: null, startIsSpecial: null, endIsSpecial: null,
    });
    if (e.label) {
      // Excalidraw would re-centre a bound label on the path midpoint (often a corner); keep dgm's placement as
      // a free text grouped with its arrow, so both still move together
      const l = e.label, gid = `${id}:group`;
      el.groupIds = [gid];
      // Excalidraw text has no background: a borderless knockout keeps the line from striking through
      base(`${id}:knockout`, 'rectangle', l.x, l.y, l.w, l.h, {
        strokeColor: 'transparent', backgroundColor: theme.labelBg, roundness: { type: 3 }, groupIds: [gid],
      });
      text(`${id}:label`, l.lines.join('\n'), l.x, l.y + l.h / 2 - (l.lines.length * LABEL_SIZE * LINE_HEIGHT) / 2, l.w, LABEL_SIZE, theme.labelText, {
        groupIds: [gid],
      });
    }
  }

  if (scene.title) text('title', scene.title, 32, 18, Math.max(100, scene.title.length * 10), 20, theme.text, { textAlign: 'left', verticalAlign: 'top' });

  return {
    type: 'excalidraw', version: 2, source: 'dgm',
    elements: els,
    appState: { viewBackgroundColor: theme.bg, gridSize: null, currentItemRoughness: 0, currentItemFontFamily: HELVETICA, currentItemStrokeWidth: STROKE },
    files: {},
  };
}

function shift(s: Scene, dy: number): Scene {
  return {
    ...s,
    nodes: s.nodes.map(n => ({ ...n, y: n.y + dy })),
    groups: s.groups.map(g => ({ ...g, y: g.y + dy })),
    edges: s.edges.map(e => ({
      ...e, points: e.points.map((v, i) => (i % 2 ? v + dy : v)),
      ...(e.label ? { label: { ...e.label, y: e.label.y + dy } } : {}),
    })),
  };
}
