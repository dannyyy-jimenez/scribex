import { sankey, force } from './network.ts';
import { spatial } from './spatial.ts';
import { hierarchy } from './hierarchy.ts';
import type { Doc, Node } from '@scribex/core';
import type { Scene, SceneNode } from './types.ts';
import { splitLabel, textWidth } from './measure.ts';
import { plotChart } from './plot.ts';

function metric(n: Node): number {
  const value = n.style?.value;
  if (!value?.trim() || !Number.isFinite(Number(value))) throw Error(`${n.id} needs a finite value`);
  return Number(value);
}

function scale(values: Iterable<number>) {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  // Normalize first to avoid overflow when the endpoints have opposite signs.
  const k = Math.max(Math.abs(lo), Math.abs(hi));
  return (v: number) => lo === hi ? 0.5 : (v / k - lo / k) / (hi / k - lo / k);
}

export function heatGraph(doc: Doc, flow: (d: Doc) => Scene): Scene {
  const nodes = new Map(doc.nodes);
  const values = new Map<string, number>();
  const explicit = [...nodes.values()].some(n => n.style?.value !== undefined);
  // color: in | out | total (default). A self-loop counts on each end it touches, so total counts it twice.
  const mode = doc.meta.color === 'in' || doc.meta.color === 'out' ? doc.meta.color : 'total';
  if (!explicit) {
    for (const n of nodes.values()) values.set(n.id, 0);
    for (const e of doc.edges.values()) {
      if (mode !== 'in') values.set(e.from, (values.get(e.from) ?? 0) + 1);
      if (mode !== 'out') values.set(e.to, (values.get(e.to) ?? 0) + 1);
    }
  }
  for (const n of nodes.values()) {
    if (n.style?.pin || (explicit && n.style?.value === undefined)) continue;
    if (explicit) values.set(n.id, metric(n));
    const sep = n.label.includes(' | ') ? ' · ' : ' | ';
    nodes.set(n.id, { ...n, label: n.label + sep + values.get(n.id) });
  }
  const scene = flow({ ...doc, nodes });
  const heat = scale(values.values());
  for (const n of scene.nodes) {
    const v = values.get(n.id);
    if (v !== undefined && !n.style?.pin) n.heat = heat(v);
  }
  return scene;
}

const width = (label: string) => Math.ceil(textWidth(label, 14, true)) + 24;

function matrix(doc: Doc, scene: Scene) {
  if (doc.groups.size) throw Error('Heatmaps use row labels and columns instead of groups');
  const rows = new Map<string, number>(), columns = new Map<string, number>();
  const cells = new Set<string>();
  const values = new Map<string, number>();
  let left = 0, step = 66, min = Infinity, max = -Infinity;
  for (const n of doc.nodes.values()) {
    const col = n.style?.column;
    if (!col) throw Error(`${n.id} needs a column`);
    if (!rows.has(n.label)) rows.set(n.label, rows.size);
    if (!columns.has(col)) columns.set(col, columns.size);
    const key = JSON.stringify([n.label, col]);
    if (cells.has(key)) throw Error(`Duplicate heatmap cell ${key}`);
    cells.add(key);
    const v = metric(n);
    values.set(n.id, v);
    min = Math.min(min, v); max = Math.max(max, v);
    left = Math.max(left, width(n.label));
    step = Math.max(step, width(col), width(String(v)));
  }
  const heat = scale(values.values());
  const x = (i: number) => 32 + left + step * i;
  const y = (i: number) => 60 + 44 * i;
  function header(id: string, text: string, x: number, y: number, w: number) {
    scene.nodes.push({ id, shape: 'text', lines: [text], x, y, w, h: 44 });
  }
  for (const [name, i] of rows) header('row:' + name, name, 32, y(i), left);
  for (const [name, i] of columns) header('col:' + name, name, x(i), 16, step);
  for (const n of doc.nodes.values()) {
    const v = values.get(n.id)!;
    scene.nodes.push({ id: n.id, shape: 'box', lines: [String(v)], cell: true, heat: heat(v),
      cellTitle: [n.label, n.style!.column, v].join(' · '),
      x: x(columns.get(n.style!.column)!), y: y(rows.get(n.label)!), w: step, h: 44 });
  }
  scene.width = x(columns.size) + 32;
  if (min < max) {
    scene.heatScale = { min, max };
    scene.width = Math.max(scene.width, 200 + 2*Math.max(width(String(min)), width(String(max))));
  }
  scene.height = y(rows.size) + (scene.heatScale ? 64 : 32);
}

function bubbles(doc: Doc, scene: Scene) {
  const clusters = new Map<string | undefined, SceneNode[]>();
  let max = 0;
  for (const g of doc.groups.values()) if (g.parent) throw Error('Bubble groups must be flat');
  for (const n of doc.nodes.values()) {
    const v = metric(n);
    if (v < 0) throw Error(`${n.id} needs a nonnegative value`);
    max = Math.max(max, v);
    if (!clusters.has(n.group)) clusters.set(n.group, []);
    const group = n.group ? doc.groups.get(n.group) : undefined;
    clusters.get(n.group)!.push({ id: n.id, x: 0, y: 0, w: Math.max(108, width(n.label), width(String(v))),
      h: 132, shape: 'circle', lines: [n.label], sub: [String(v)], style: n.style?.role ? n.style : group?.style ?? n.style });
  }
  let y = 32;
  for (const [id, nodes] of clusters) {
    const g = id ? doc.groups.get(id) : undefined;
    const cols = Math.min(nodes.length, Math.max(4, Math.ceil(Math.sqrt(nodes.length * 2))));
    const w = nodes.reduce((w, n) => Math.max(w, n.w), 0);
    const head = g ? 36 : 0;
    const h = head + Math.ceil(nodes.length / cols) * 136 + 12;
    const span = Math.max(cols * w + 24, g ? width(g.label) + 24 : 0);
    if (g) scene.groups.push({ ...g, depth: 0, x: 32, y, w: span, h });
    nodes.forEach((n, i) => {
      const row = Math.floor(i / cols);
      const count = Math.min(cols, nodes.length - row * cols);
      n.x = 32 + (span - w * count) / 2 + (i % cols) * w;
      n.y = y + head + row * 136;
      n.w = w;
      n.bubbleRadius = max ? 40 * Math.sqrt(Number(n.sub![0]) / max) : 0;
      scene.nodes.push(n);
    });
    scene.width = Math.max(scene.width, span + 64);
    y += h + 16;
  }
  scene.height = y + 16;
}

/** Chart marks have no room for a description: show the title only, as `Title | description` does on a flowchart node. */
function titles(doc: Doc): Doc {
  const title = <T extends { label: string }>(m: Map<string, T>) =>
    new Map([...m].map(([id, a]) => [id, a.label.includes(' | ') ? { ...a, label: splitLabel(a.label).title } : a]));
  return { ...doc, nodes: title(doc.nodes), groups: title(doc.groups) };
}

export function chart(source: Doc, prev?: Scene, compare?: Doc): Scene {
  const kind = source.meta.type;
  // heatmap rows are keyed by their label, and hierarchy marks keep the description for their tooltip
  const doc = ['heatmap', 'treemap', 'pack', 'sunburst', 'chart'].includes(kind) ? source : titles(source);
  if (doc.edges.size && !['force', 'sankey', 'chart'].includes(kind)) throw Error('Use heatgraph for connected nodes');
  if (doc.groups.size && ['force', 'sankey', 'voronoi', 'density'].includes(kind)) throw Error(kind + ' requires flat input');
  const start = performance.now();
  const scene: Scene = { direction: 'down', title: doc.meta.title, theme: doc.meta.theme,
    nodes: [], groups: [], edges: [], width: 64, height: 64, stats: { ms: 0, crossings: 0 } };
  if (kind === 'chart') plotChart(doc, scene, compare);
  else if (kind === 'force') force(doc, scene, prev);
  else if (kind === 'sankey') sankey(doc, scene);
  else if (kind === 'voronoi' || kind === 'density') spatial(doc, scene);
  else if (kind === 'heatmap') matrix(doc, scene);
  else if (doc.meta.type === 'bubbles') bubbles(doc, scene);
  else hierarchy(doc, scene);
  scene.width = Math.max(scene.width, 64 + textWidth(scene.title ?? '', 16, true));
  scene.stats.ms = Math.round((performance.now() - start) * 100) / 100;
  return scene;
}
