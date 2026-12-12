import type { Doc, Op, Style } from './types.ts';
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
  for (const n of a.nodes.values()) if (!b.nodes.has(n.id)) ops.push({ op: 'del_node', id: n.id });
  for (const g of a.groups.values()) if (!b.groups.has(g.id)) ops.push({ op: 'del_group', id: g.id });
  return ops;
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
  problems.push(...apply(doc, parsed.ops));
  const errors = parsed.diagnostics.some(d => d.severity === 'error');
  return { ok: !errors, doc, ops: parsed.ops, version: versionOf(doc), problems };
}

/** Alias of `patchText`, kept for code written against the tree-shaking API. */
export const patchDoc = patchText;
