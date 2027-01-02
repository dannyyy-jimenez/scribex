// Chart data, group cycles and size limits as diagnostics (with source lines) instead of thrown exceptions.
import { codingIssues, groupIssues, groupShape, lineOf, type Diagnostic, type Doc } from '@scribex/core';

/** Bounds for a diagram laid out synchronously (the CLI, and a Durable Object request). */
export const LIMITS = {
  nodes: 5000,
  edges: 12000,
  groups: 2000,
  /** Parent-chain depth. Deeper nesting is cubic in the layered layout and then overflows the stack. */
  depth: 32,
} as const;

export class DiagramError extends Error {
  readonly diagnostics: Diagnostic[];
  constructor(message: string, diagnostics: Diagnostic[] = []) {
    super(message);
    this.name = 'DiagramError';
    this.diagnostics = diagnostics;
  }
}

import { chartProblems } from './chartcheck.ts';
const CHARTS = new Set(['chart', 'heatmap', 'bubbles', 'pack', 'treemap', 'sunburst', 'force', 'sankey', 'density', 'voronoi', 'heatgraph']);

/**
 * The first edge, in source order, that completes a directed cycle. Edges before it form a DAG, so the
 * search stops at the link that closed the loop (a self-loop, or an edge back to a node that can already reach it).
 */
function closingCycle<E extends { from: string; to: string }>(edges: Iterable<E>): { edge: E; path: string } | undefined {
  const adj = new Map<string, string[]>();
  const pathTo = (start: string, goal: string): string[] | undefined => {
    const prev = new Map<string, string>();
    const queue = [start];
    const seen = new Set([start]);
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i];
      for (const next of adj.get(id) ?? []) {
        if (seen.has(next)) continue;
        prev.set(next, id);
        if (next === goal) {
          const path = [goal];
          for (let cur = goal; cur !== start;) { cur = prev.get(cur)!; path.push(cur); }
          path.reverse();
          return path;
        }
        seen.add(next);
        queue.push(next);
      }
    }
    return undefined;
  };
  for (const e of edges) {
    if (e.from === e.to) return { edge: e, path: `${e.from} -> ${e.to}` };
    const via = pathTo(e.to, e.from);
    if (via) return { edge: e, path: `${via.join(' -> ')} -> ${e.to}` };
    const list = adj.get(e.from);
    if (list) list.push(e.to); else adj.set(e.from, [e.to]);
  }
  return undefined;
}

function at(n: { } | undefined): number { return lineOf(n); }

function finite(raw: string | undefined): number | undefined {
  if (raw === undefined || !raw.trim()) return undefined;
  const v = Number(raw);
  return Number.isFinite(v) ? v : undefined;
}

/** Every problem with this document, including ones past the first. Layout refuses when any severity is `error`. */
export function diagnose(doc: Doc): Diagnostic[] {
  const out: Diagnostic[] = [];
  const err = (line: number, message: string, hint?: string) => out.push({ line, col: 1, severity: 'error', message, hint });
  const type = doc.meta.type;
  const layered = !type || type === 'flowchart' || type === 'flow' || type === 'state' || type === 'heatgraph';

  if (doc.nodes.size > LIMITS.nodes) err(1, `This diagram has ${doc.nodes.size} nodes; the limit is ${LIMITS.nodes}.`, 'split it into smaller diagrams');
  if (doc.edges.size > LIMITS.edges) err(1, `This diagram has ${doc.edges.size} edges; the limit is ${LIMITS.edges}.`, 'split it into smaller diagrams');
  if (doc.groups.size > LIMITS.groups) err(1, `This diagram has ${doc.groups.size} groups; the limit is ${LIMITS.groups}.`);
  const shape = groupShape(doc);
  if (shape.depth > LIMITS.depth)
    err(1, `Group nesting is ${shape.depth} levels deep; the limit is ${LIMITS.depth}.`, 'flatten the groups — deep nesting is slow and then overflows the stack');
  out.push(...groupIssues(doc));

  // Density is bounded at every size: a few dozen nodes with a near-complete edge set still takes minutes.
  if (layered && doc.nodes.size >= 2 && doc.edges.size >= 80) {
    const n = doc.nodes.size;
    const cap = n < 200 ? 6 : n < 800 ? 4 : n < 1500 ? 2.5 : 2;
    if (doc.edges.size >= n * cap)
      err(1, `This flowchart has ${n} nodes and ${doc.edges.size} edges, which is too dense to lay out.`, `keep under about ${cap} edges per node, or split the diagram`);
  }
  const notes = [...doc.nodes.values()].filter(node => node.shape === 'note').length;
  if (notes > 400) err(1, `This diagram has ${notes} notes; the limit is 400.`, 'split the notes across diagrams — placing every one is slow');
  for (const issue of codingIssues(doc)) err(issue.line, issue.message);
  const byLine = () => out.sort((a, b) => a.line - b.line || (a.message < b.message ? -1 : a.message > b.message ? 1 : 0));

  if (!type || !CHARTS.has(type)) return byLine();

  if (type === 'chart') {
    for (const p of chartProblems(doc)) {
      const node = p.id ? doc.nodes.get(p.id) : undefined, edge = p.id ? doc.edges.get(p.id) : undefined;
      err(node ? at(node) : edge ? lineOf(edge) : 1, p.message, p.hint);
    }
    return byLine();
  }

  const flat = ['force', 'sankey', 'voronoi', 'density'].includes(type);
  if (doc.edges.size && !['force', 'sankey', 'heatgraph'].includes(type)) {
    const edge = [...doc.edges.values()].sort((a, b) => lineOf(a) - lineOf(b))[0];
    err(lineOf(edge), `Use heatgraph for connected nodes (${edge.id})`, 'pack, treemap, sunburst, heatmap, bubbles, density and voronoi do not draw edges');
  }
  if (doc.groups.size && flat) err(1, `${type} requires flat input`, 'remove groups');
  if (type === 'heatmap' && doc.groups.size) err(1, 'Heatmaps use row labels and columns instead of groups');
  if (type === 'bubbles') for (const g of doc.groups.values()) if (g.parent) err(at(g), 'Bubble groups must be flat', 'remove parent=');

  if (type === 'pack' || type === 'treemap' || type === 'sunburst') {
    for (const n of doc.nodes.values()) {
      const v = finite(n.style?.value);
      if (!(v !== undefined && v > 0)) err(at(n), `${n.id} needs a positive finite value`, 'write [value=42] on the leaf');
    }
    let total = 0;
    for (const n of doc.nodes.values()) { const v = finite(n.style?.value); if (v && v > 0) total += v; }
    if (!Number.isFinite(total)) err(1, 'Hierarchy total exceeds numeric range');
  }

  if (type === 'heatmap') {
    const cells = new Set<string>();
    for (const n of doc.nodes.values()) {
      const col = n.style?.column;
      if (!col) err(at(n), `${n.id} needs a column`, 'write [column=Q1, value=42]');
      if (finite(n.style?.value) === undefined) err(at(n), `${n.id} needs a finite value`, 'write [value=42]');
      if (col) {
        const key = JSON.stringify([n.label, col]);
        if (cells.has(key)) err(at(n), `Duplicate heatmap cell ${key}`);
        else cells.add(key);
      }
    }
  }

  if (type === 'bubbles') for (const n of doc.nodes.values()) {
    const v = finite(n.style?.value);
    if (v === undefined) err(at(n), `${n.id} needs a finite value`, 'write [value=42]');
    else if (v < 0) err(at(n), `${n.id} needs a nonnegative value`);
  }

  if (type === 'heatgraph') {
    const explicit = [...doc.nodes.values()].some(n => n.style?.value !== undefined);
    if (explicit) for (const n of doc.nodes.values()) {
      if (n.style?.pin || n.style?.value === undefined) continue;
      if (finite(n.style.value) === undefined) err(at(n), `${n.id} needs a finite value`);
    }
  }

  if (type === 'force') {
    if (doc.nodes.size > 400) err(1, 'Use force on a neighborhood of at most 400 nodes');
    for (const e of doc.edges.values()) if (e.from === e.to) err(at(e), 'Use a flowchart for self loops');
  }

  if (type === 'sankey') {
    const outw = new Map<string, number>(), inw = new Map<string, number>();
    const flow: { from: string; to: string }[] = [];
    for (const n of doc.nodes.values()) { outw.set(n.id, 0); inw.set(n.id, 0); }
    for (const e of doc.edges.values()) {
      const v = finite(e.style?.value);
      if (e.arrow !== 'end' || v === undefined || v <= 0) err(at(e), 'Sankey needs directed links with positive values', 'write a -> b [value=4]');
      else {
        outw.set(e.from, (outw.get(e.from) ?? 0) + v);
        inw.set(e.to, (inw.get(e.to) ?? 0) + v);
        flow.push(e);
      }
    }
    const cycle = closingCycle(flow);
    if (cycle) err(at(cycle.edge), `${cycle.edge.from} -> ${cycle.edge.to} closes a cycle ${cycle.path}`);
    const touched = new Set<string>();
    for (const e of doc.edges.values()) { touched.add(e.from); touched.add(e.to); }
    for (const n of doc.nodes.values()) {
      if ((outw.get(n.id) ?? 0) > 0 || (inw.get(n.id) ?? 0) > 0) continue;
      // a node whose only links were rejected above already has a value error; don't repeat it
      if (touched.has(n.id)) continue;
      err(at(n), `Connect ${n.id}: every Sankey node needs a link`);
    }
    let peak = 0;
    for (const n of outw.values()) peak += n;
    if (!Number.isFinite(peak)) err(1, 'Total flow exceeds numeric range');
  }

  if (type === 'voronoi' || type === 'density') {
    const sites = new Set<string>();
    for (const n of doc.nodes.values()) {
      const x = finite(n.style?.x), y = finite(n.style?.y);
      if (!(x !== undefined && y !== undefined && x >= 0 && x <= 100 && y >= 0 && y <= 100))
        err(at(n), `${n.id} needs x and y measurements in [0, 100]`, 'write [x=10, y=20]');
      else if (type === 'voronoi') {
        const key = `${x},${y}`;
        if (sites.has(key)) err(at(n), 'Voronoi sites must be distinct');
        sites.add(key);
      }
      if (type === 'density') {
        const w = n.style?.value === undefined ? 1 : finite(n.style.value);
        if (!(w !== undefined && w > 0)) err(at(n), 'Density weights must be positive and finite');
      }
    }
  }
  return byLine();
}

export function formatDiagnostic(d: Diagnostic): string {
  return `line ${d.line}: ${d.message}${d.hint ? ` (${d.hint})` : ''}`;
}

/** Throw DiagramError when diagnose reports an error. Warnings are left to the caller. */
export function assertDiagram(doc: Doc): void {
  const errors = diagnose(doc).filter(d => d.severity === 'error');
  if (errors.length) throw new DiagramError(errors.map(formatDiagnostic).join('\n'), errors);
}
