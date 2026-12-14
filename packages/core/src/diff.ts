import type { Doc, Edge, Op, Style } from './types.ts';
import { apply, clone } from './apply.ts';
import { parseOps } from './parse.ts';
import { print, printPatch } from './print.ts';
import { hash } from './util.ts';

function styleDiff(a: Style | undefined, b: Style | undefined): Record<string, string | null> | undefined {
  const out: Record<string, string | null> = {};
  let any = false;
  for (const k in a) if (!b || !(k in b)) { out[k] = null; any = true; }
  for (const k in b) if (!a || a[k] !== b[k]) { out[k] = b[k]; any = true; }
  return any ? out : undefined;
}

/** Minimal semantic diff: ops that turn `a` into `b`. O(n) because ids are stable. */
export function diff(a: Doc, b: Doc): Op[] {
  const ops: Op[] = [];
  for (const k of new Set([...Object.keys(a.meta), ...Object.keys(b.meta)]))
    if (a.meta[k] !== b.meta[k]) ops.push({ op: 'set_meta', key: k, value: b.meta[k] ?? null });

  for (const g of b.groups.values()) {
    const o = a.groups.get(g.id);
    if (!o) {
      const op: Op = { op: 'put_group', id: g.id, label: g.label };
      if (g.parent) op.parent = g.parent;
      if (g.style) op.style = { ...g.style };
      ops.push(op);
    } else {
      const op: Extract<Op, { op: 'put_group' }> = { op: 'put_group', id: g.id };
      if (o.label !== g.label) op.label = g.label;
      if (o.parent !== g.parent) op.parent = g.parent ?? null;
      const sd = styleDiff(o.style, g.style);
      if (sd) op.style = sd;
      if (Object.keys(op).length > 2) ops.push(op);
    }
  }
  for (const n of b.nodes.values()) {
    const o = a.nodes.get(n.id);
    if (!o) {
      const op: Extract<Op, { op: 'put_node' }> = { op: 'put_node', id: n.id, label: n.label };
      if (n.shape !== 'box') op.shape = n.shape;
      if (n.group) op.group = n.group;
      if (n.style) op.style = { ...n.style };
      ops.push(op);
    } else {
      const op: Extract<Op, { op: 'put_node' }> = { op: 'put_node', id: n.id };
      if (o.label !== n.label) op.label = n.label;
      if (o.shape !== n.shape) op.shape = n.shape;
      if (o.group !== n.group) op.group = n.group ?? null;
      const sd = styleDiff(o.style, n.style);
      if (sd) op.style = sd;
      if (Object.keys(op).length > 2) ops.push(op);
    }
  }
  for (const e of a.edges.values())
    if (!b.edges.has(e.id) && b.nodes.has(e.from) && b.nodes.has(e.to)) ops.push({ op: 'del_edge', id: e.id });
  for (const e of b.edges.values()) {
    const o = a.edges.get(e.id);
    if (!o) {
      const op: Extract<Op, { op: 'put_edge' }> = { op: 'put_edge', id: e.id, from: e.from, to: e.to, line: e.line, arrow: e.arrow };
      if (e.label !== undefined) op.label = e.label;
      if (e.style) op.style = { ...e.style };
      ops.push(op);
    } else {
      const sd = styleDiff(o.style, e.style);
      if (o.label !== e.label || o.line !== e.line || o.arrow !== e.arrow || sd) {
        const op: Extract<Op, { op: 'put_edge' }> = { op: 'put_edge', id: e.id, from: e.from, to: e.to, line: e.line, arrow: e.arrow };
        if (o.label !== e.label) op.label = e.label ?? null;
        if (sd) op.style = sd;
        ops.push(op);
      }
    }
  }
  for (const n of a.nodes.values()) if (!b.nodes.has(n.id) && !b.groups.has(n.id)) ops.push({ op: 'del_node', id: n.id });
  for (const g of a.groups.values()) if (!b.groups.has(g.id) && !b.nodes.has(g.id)) ops.push({ op: 'del_group', id: g.id });
  // an id that changes kind has to be removed before the new kind is added, or the put is skipped and a blank group is left
  const first: Op[] = [];
  for (const g of b.groups.values()) if (a.nodes.has(g.id)) first.push({ op: 'del_node', id: g.id });
  for (const n of b.nodes.values()) if (a.groups.has(n.id)) first.push({ op: 'del_group', id: n.id });
  return dropFlowchartOrder(a, b, placeNodes(a, b, placeGroups(a, b, placeEdges(a, b, [...first, ...ops]))));
}

/** Group order is part of the printed document. Move groups that would otherwise stay where `a` left them. */
function placeGroups(a: Doc, b: Doc, ops: Op[]): Op[] {
  const deleted = new Set(ops.filter(o => o.op === 'del_group').map(o => o.id));
  let order = [...a.groups.keys()].filter(id => !deleted.has(id) && b.groups.has(id));
  const puts = new Map<string, Extract<Op, { op: 'put_group' }>>();
  for (const o of ops) if (o.op === 'put_group') puts.set(o.id, { ...o, style: o.style ? { ...o.style } : undefined });
  const emitted: Extract<Op, { op: 'put_group' }>[] = [];
  const emittedIds = new Set<string>();
  const take = (id: string) => {
    const op = puts.get(id);
    if (op && !emittedIds.has(id)) { emitted.push(op); emittedIds.add(id); }
  };
  let pred: string | undefined;
  let moved = false;
  for (const id of b.groups.keys()) {
    const cur = order.indexOf(id);
    const want = pred === undefined ? 0 : order.indexOf(pred) + 1;
    const naturalAppend = cur < 0 && (pred === undefined ? order.length === 0 : order[order.length - 1] === pred);
    if (cur === want || naturalAppend) {
      take(id);
      if (cur < 0) order.push(id);
      pred = id;
      continue;
    }
    const op = puts.get(id) ?? { op: 'put_group' as const, id };
    const style: Record<string, string | null> = { ...(op.style ?? {}) };
    if (pred === undefined) {
      const anchor = order.find(x => x !== id);
      if (anchor) style.before = anchor;
    } else style.after = pred;
    op.style = style;
    puts.set(id, op);
    if (!emittedIds.has(id)) { emitted.push(op); emittedIds.add(id); }
    if (cur >= 0) order.splice(cur, 1);
    order.splice(pred === undefined ? 0 : order.indexOf(pred) + 1, 0, id);
    pred = id;
    moved = true;
  }
  if (!moved) return ops;
  const out: Op[] = [];
  let inserted = false;
  for (const o of ops) {
    if (o.op === 'put_group') {
      if (!inserted) { out.push(...emitted); inserted = true; }
      continue;
    }
    out.push(o);
  }
  if (!inserted) out.unshift(...emitted);
  return out;
}

/** A flowchart patch that only moves edges is noise. When the patch changes anything else, edge order is kept. */
function dropFlowchartOrder(a: Doc, b: Doc, ops: Op[]): Op[] {
  if (a.meta.type === 'sequence' || b.meta.type === 'sequence') return ops;
  const orderOnly = (o: Op) => {
    if (o.op !== 'put_edge') return false;
    const prev = a.edges.get(o.id);
    if (!prev || o.from !== prev.from || o.to !== prev.to) return false;
    if (o.label !== undefined && o.label !== prev.label) return false;
    if (o.line && o.line !== prev.line) return false;
    if (o.arrow && o.arrow !== prev.arrow) return false;
    const style = { ...(o.style ?? {}) };
    delete style.after;
    delete style.before;
    for (const k in style) {
      const was = prev.style?.[k];
      if (style[k] === null ? was !== undefined : style[k] !== was) return false;
    }
    return !!(o.style && ('after' in o.style || 'before' in o.style));
  };
  if (ops.some(o => !orderOnly(o))) return ops;
  return ops.filter(o => !orderOnly(o));
}

/**
 * Edge order is part of the document (it is the message order of a sequence diagram).
 * New edges would otherwise append. When the order would not match `b`, each edge that
 * is out of place is tagged `[after=]` or `[before=]`; apply uses the hint and does not store it.
 * Hints are emitted in `b`'s order so each anchor already exists when the op is applied.
 */
function placeEdges(a: Doc, b: Doc, ops: Op[]): Op[] {
  const removedNodes = new Set(ops.filter(o => o.op === 'del_node').map(o => o.id));
  const deleted = new Set(ops.filter(o => o.op === 'del_edge').map(o => o.id));
  // Deleting a node drops its edges without a del_edge line. Those edges cannot anchor a placement hint.
  for (const e of a.edges.values()) if (removedNodes.has(e.from) || removedNodes.has(e.to)) deleted.add(e.id);
  let order = [...a.edges.keys()].filter(id => !deleted.has(id));
  const puts = new Map<string, Extract<Op, { op: 'put_edge' }>>();
  for (const o of ops) if (o.op === 'put_edge') puts.set(o.id, { ...o, style: o.style ? { ...o.style } : undefined });
  const emitted: Extract<Op, { op: 'put_edge' }>[] = [];
  const emittedIds = new Set<string>();
  const bare = (e: Edge): Extract<Op, { op: 'put_edge' }> =>
    ({ op: 'put_edge', id: e.id, from: e.from, to: e.to, line: e.line, arrow: e.arrow });
  const take = (id: string) => {
    const op = puts.get(id);
    if (op && !emittedIds.has(id)) { emitted.push(op); emittedIds.add(id); }
    return op;
  };
  let pred: string | undefined;
  for (const id of b.edges.keys()) {
    const cur = order.indexOf(id);
    const want = pred === undefined ? 0 : order.indexOf(pred) + 1;
    // a new edge that belongs at the end lands there by itself; no [after=] needed
    const naturalAppend = cur < 0 && (pred === undefined ? order.length === 0 : order[order.length - 1] === pred);
    if (cur === want || naturalAppend) {
      take(id);
      if (cur < 0) order.push(id);
      pred = id;
      continue;
    }
    const op = puts.get(id) ?? bare(b.edges.get(id)!);
    const style: Record<string, string | null> = { ...(op.style ?? {}) };
    if (pred === undefined) {
      const anchor = order.find(x => x !== id);
      if (anchor) style.before = anchor;
    } else style.after = pred;
    op.style = style;
    puts.set(id, op);
    if (!emittedIds.has(id)) { emitted.push(op); emittedIds.add(id); }
    if (cur >= 0) order.splice(cur, 1);
    order.splice(pred === undefined ? 0 : order.indexOf(pred) + 1, 0, id);
    pred = id;
  }
  if (!emitted.length) return ops;
  // A delete that frees an id for the other kind has to stay ahead of the edges that reuse it. Other deletes can
  // follow the edges: an edge anchor must still be in the diagram when the edge is placed.
  const kindChange = (o: Op) => (o.op === 'del_group' && b.nodes.has(o.id)) || (o.op === 'del_node' && b.groups.has(o.id));
  const out: Op[] = [];
  let inserted = false;
  for (const o of ops) {
    if (o.op === 'put_edge') {
      if (!inserted) { out.push(...emitted); inserted = true; }
      continue;
    }
    // Place edges before they are deleted, so an [after=] anchor still exists, and after nodes are declared.
    if (!inserted && o.op === 'del_edge') { out.push(...emitted); inserted = true; }
    if (!inserted && (o.op === 'del_node' || o.op === 'del_group') && !kindChange(o)) { out.push(...emitted); inserted = true; }
    out.push(o);
  }
  if (!inserted) out.push(...emitted);
  return out;
}

/** Declaration order is part of the document (it is the version hash, and the column order of a sequence). */
function placeNodes(a: Doc, b: Doc, ops: Op[]): Op[] {
  const structural = (id: string, doc: Doc) => doc.nodes.get(id)?.shape !== 'note';
  const deleted = new Set(ops.filter(o => o.op === 'del_node').map(o => o.id));
  let order = [...a.nodes.keys()].filter(id => !deleted.has(id) && b.nodes.has(id) && structural(id, b));
  const puts = new Map<string, Extract<Op, { op: 'put_node' }>>();
  for (const o of ops) if (o.op === 'put_node' && structural(o.id, b)) puts.set(o.id, { ...o, style: o.style ? { ...o.style } : undefined });
  const emitted: Extract<Op, { op: 'put_node' }>[] = [];
  const emittedIds = new Set<string>();
  const bare = (id: string): Extract<Op, { op: 'put_node' }> => ({ op: 'put_node', id });
  const take = (id: string) => {
    const op = puts.get(id);
    if (op && !emittedIds.has(id)) { emitted.push(op); emittedIds.add(id); }
  };
  let pred: string | undefined;
  let moved = false;
  for (const id of b.nodes.keys()) {
    if (!structural(id, b)) continue;
    const cur = order.indexOf(id);
    const want = pred === undefined ? 0 : order.indexOf(pred) + 1;
    const naturalAppend = cur < 0 && (pred === undefined ? order.length === 0 : order[order.length - 1] === pred);
    if (cur === want || naturalAppend) {
      take(id);
      if (cur < 0) order.push(id);
      pred = id;
      continue;
    }
    const op = puts.get(id) ?? bare(id);
    const style: Record<string, string | null> = { ...(op.style ?? {}) };
    if (pred === undefined) {
      const anchor = order.find(x => x !== id);
      if (anchor) style.before = anchor;
    } else style.after = pred;
    op.style = style;
    puts.set(id, op);
    if (!emittedIds.has(id)) { emitted.push(op); emittedIds.add(id); }
    if (cur >= 0) order.splice(cur, 1);
    order.splice(pred === undefined ? 0 : order.indexOf(pred) + 1, 0, id);
    pred = id;
    moved = true;
  }
  if (!moved) return ops;
  const out: Op[] = [];
  let inserted = false;
  for (const o of ops) {
    if (o.op === 'put_node' && structural(o.id, b)) {
      if (!inserted) { out.push(...emitted); inserted = true; }
      continue;
    }
    out.push(o);
  }
  if (!inserted) out.unshift(...emitted);
  return out;
}

export const versionOf = (doc: Doc): string => hash(print(doc));

/** Text diff in patch syntax, with an @base guard. */
export function diffText(a: Doc, b: Doc): string {
  return printPatch(diff(a, b), { base: a, baseHash: versionOf(a) });
}

export interface PatchResult {
  ok: boolean;
  doc: Doc;
  ops: Op[];
  version: string;
  problems: string[];
  conflict?: { expected: string; actual: string };
}

/** Apply a text patch without the coding-diagram rules (see `patchText`). Does not mutate `base`. */
/** Apply a patch to a document. Never throws; check `ok`, `conflict` and `problems`. */
export function patchText(base: Doc, patch: string, opts: { force?: boolean } = {}): PatchResult {
  const parsed = parseOps(patch, 'patch', base);
  const problems = parsed.diagnostics.map(d => `line ${d.line}: ${d.message}${d.hint ? ` (${d.hint})` : ''}`);
  const actual = versionOf(base);
  if (parsed.base && parsed.base !== actual && !opts.force)
    return { ok: false, doc: base, ops: [], version: actual, problems, conflict: { expected: parsed.base, actual } };
  const doc = clone(base);
  const applied = apply(doc, parsed.ops);
  problems.push(...applied);
  const errors = parsed.diagnostics.some(d => d.severity === 'error') || applied.length > 0;
  return { ok: !errors, doc, ops: parsed.ops, version: versionOf(doc), problems };
}

/** Alias of `patchText`, kept for code written against the tree-shaking API. */
export const patchDoc = patchText;
