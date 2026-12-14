import type { Doc, Edge, Group, Node, Op, Style } from './types.ts';
import { setLine } from './loc.ts';

function mergeStyle(cur: Style | undefined, patch: Record<string, string | null> | undefined): Style | undefined {
  if (!patch) return cur;
  const out: Style = { ...cur };
  for (const k in patch) { const v = patch[k]; if (v === null) delete out[k]; else out[k] = v; }
  return Object.keys(out).length ? out : undefined;
}

function ensureGroup(doc: Doc, id: string) {
  if (!doc.groups.has(id)) doc.groups.set(id, { id, label: id });
}

/** `after` / `before` on an edge are placement hints (sequence inserts), not stored style. */
function placement(style: Record<string, string | null> | undefined): { after?: string | null; before?: string | null; rest?: Record<string, string | null> } {
  if (!style) return {};
  const rest: Record<string, string | null> = {};
  for (const k in style) if (k !== 'after' && k !== 'before') rest[k] = style[k];
  return { after: style.after, before: style.before, rest: Object.keys(rest).length ? rest : undefined };
}

/** Move `id` to just after `after` or just before `before`. Unknown anchors leave it where it is. */
function relocate(doc: Doc, id: string, hint: { after?: string | null; before?: string | null }) {
  const edge = doc.edges.get(id);
  if (!edge) return;
  const entries = [...doc.edges].filter(([k]) => k !== id);
  let at = entries.length;
  if (hint.before) {
    const i = entries.findIndex(([k]) => k === hint.before);
    if (i >= 0) at = i;
  } else if (hint.after) {
    const i = entries.findIndex(([k]) => k === hint.after);
    if (i >= 0) at = i + 1;
  } else return;
  entries.splice(at, 0, [id, edge]);
  doc.edges.clear();
  for (const [k, v] of entries) doc.edges.set(k, v);
}

/**
 * Apply ops to a doc IN PLACE (clone first if you need the old one).
 * Returns human-readable problems; ops that fail are skipped, the rest still apply.
 */
export function apply(doc: Doc, ops: readonly Op[]): string[] {
  const problems: string[] = [];
  for (const o of ops) {
    switch (o.op) {
      case 'put_node': {
        const cur = doc.nodes.get(o.id);
        if (cur) {
          if (o.implicit) break; // a mere reference never changes an existing node
          if (o.label !== undefined) cur.label = o.label;
          if (o.shape) cur.shape = o.shape;
          if (o.group === null) delete cur.group;
          else if (o.group) { ensureGroup(doc, o.group); cur.group = o.group; }
          const st = mergeStyle(cur.style, o.style);
          if (st) cur.style = st; else delete cur.style;
          if (o.row && !o.implicit) setLine(cur, o.row);
        } else {
          if (doc.groups.has(o.id)) { problems.push(`id '${o.id}' is already a group`); break; }
          const n: Node = { id: o.id, label: o.label ?? o.id, shape: o.shape ?? 'box' };
          if (o.group) { ensureGroup(doc, o.group); n.group = o.group; }
          const st = mergeStyle(undefined, o.style);
          if (st) n.style = st;
          doc.nodes.set(o.id, n);
          if (o.row) setLine(n, o.row);
        }
        break;
      }
      case 'del_node': {
        if (doc.nodes.delete(o.id)) {
          for (const [id, e] of doc.edges) if (e.from === o.id || e.to === o.id) doc.edges.delete(id);
        } else if (doc.groups.has(o.id)) delGroup(doc, o.id);
        else problems.push(`del: no node '${o.id}'`);
        break;
      }
      case 'put_edge': {
        for (const end of [o.from, o.to])
          if (!doc.nodes.has(end)) doc.nodes.set(end, { id: end, label: end, shape: 'box' });
        const place = placement(o.style);
        const cur = doc.edges.get(o.id);
        if (cur) {
          if (o.label === null) delete cur.label; else if (o.label !== undefined) cur.label = o.label;
          if (o.line) cur.line = o.line;
          if (o.arrow) cur.arrow = o.arrow;
          const st = mergeStyle(cur.style, place.rest);
          if (st) cur.style = st; else delete cur.style;
          if (o.row) setLine(cur, o.row);
        } else {
          const e: Edge = { id: o.id, from: o.from, to: o.to, line: o.line ?? 'solid', arrow: o.arrow ?? 'end' };
          if (o.label != null) e.label = o.label;
          const st = mergeStyle(undefined, place.rest);
          if (st) e.style = st;
          doc.edges.set(o.id, e);
          if (o.row) setLine(e, o.row);
        }
        // positional insert: [after=id] / [before=id]. Order is the meaning of a sequence diagram.
        if (place.before || place.after) relocate(doc, o.id, place);
        break;
      }
      case 'del_edge':
        if (!doc.edges.delete(o.id)) problems.push(`del: no edge '${o.id}'`);
        break;
      case 'put_group': {
        if (doc.nodes.has(o.id)) { problems.push(`id '${o.id}' is already a node`); break; }
        const cur = doc.groups.get(o.id);
        const g: Group = cur ?? { id: o.id, label: o.id };
        if (o.label !== undefined) g.label = o.label;
        if (o.parent === null) delete g.parent;
        else if (o.parent && o.parent !== o.id) { ensureGroup(doc, o.parent); g.parent = o.parent; }
        const st = mergeStyle(g.style, o.style);
        if (st) g.style = st; else delete g.style;
        if (!cur) doc.groups.set(o.id, g);
        if (o.row) setLine(g, o.row);
        break;
      }
      case 'del_group':
        if (doc.groups.has(o.id)) delGroup(doc, o.id);
        else problems.push(`del: no group '${o.id}'`);
        break;
      case 'set_meta':
        if (o.key === 'direction' && o.value !== null && !['down', 'right', 'up', 'left'].includes(o.value)) {
          problems.push(`direction must be down, right, up or left (got '${o.value}')`);
          break;
        }
        if (o.value === null) delete doc.meta[o.key]; else doc.meta[o.key] = o.value;
        break;
    }
  }
  return problems;
}

function delGroup(doc: Doc, id: string) {
  const parent = doc.groups.get(id)!.parent;
  doc.groups.delete(id);
  for (const n of doc.nodes.values()) if (n.group === id) { if (parent) n.group = parent; else delete n.group; }
  for (const g of doc.groups.values()) if (g.parent === id) { if (parent) g.parent = parent; else delete g.parent; }
}

export function clone(doc: Doc): Doc {
  const cp = <T extends { style?: Style }>(x: T): T => (x.style ? { ...x, style: { ...x.style } } : { ...x });
  return {
    meta: { ...doc.meta },
    nodes: new Map([...doc.nodes].map(([k, v]) => [k, cp(v)])),
    edges: new Map([...doc.edges].map(([k, v]) => [k, cp(v)])),
    groups: new Map([...doc.groups].map(([k, v]) => [k, cp(v)])),
  };
}
