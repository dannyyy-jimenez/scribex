import type { Doc } from './types.ts';
import { emptyDoc } from './types.ts';
import { print } from './print.ts';

/**
 * Compact outline for agents: one line per node with degree, no edges.
 * Lets an agent orient itself in a large diagram for a fraction of the tokens.
 */
export function outline(doc: Doc): string {
  const deg = new Map<string, [number, number]>();
  for (const e of doc.edges.values()) {
    const f = deg.get(e.from) ?? [0, 0]; f[1]++; deg.set(e.from, f);
    const t = deg.get(e.to) ?? [0, 0]; t[0]++; deg.set(e.to, t);
  }
  const lines = [`# ${doc.nodes.size} nodes, ${doc.edges.size} edges, ${doc.groups.size} groups`];
  for (const n of doc.nodes.values()) {
    const [i, o] = deg.get(n.id) ?? [0, 0];
    lines.push(`${n.id}${n.label !== n.id ? ` "${n.label}"` : ''}${n.group ? ` @${n.group}` : ''} in:${i} out:${o}`);
  }
  return lines.join('\n') + '\n';
}

/** The sub-diagram within `depth` hops of `ids`, in canonical text. */
export function neighborhood(doc: Doc, ids: string[], depth = 1): string {
  const keep = new Set(ids.filter(id => doc.nodes.has(id)));
  let frontier = [...keep];
  for (let d = 0; d < depth; d++) {
    const next: string[] = [];
    for (const e of doc.edges.values()) {
      if (frontier.includes(e.from) && !keep.has(e.to)) { keep.add(e.to); next.push(e.to); }
      if (frontier.includes(e.to) && !keep.has(e.from)) { keep.add(e.from); next.push(e.from); }
    }
    frontier = next;
  }
  const sub = emptyDoc();
  for (const n of doc.nodes.values()) if (keep.has(n.id)) sub.nodes.set(n.id, n);
  for (const e of doc.edges.values()) if (keep.has(e.from) && keep.has(e.to)) sub.edges.set(e.id, e);
  for (const n of sub.nodes.values()) {
    let g = n.group;
    while (g && !sub.groups.has(g)) { const gg = doc.groups.get(g); if (!gg) break; sub.groups.set(g, gg); g = gg.parent; }
  }
  return print(sub);
}
