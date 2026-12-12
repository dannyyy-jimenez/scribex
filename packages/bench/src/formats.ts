// Shared by the token benchmark and the live agent benchmark: the edit set applied to every corpus diagram
// (and the Mermaid converter, which lives in the CLI).
import type { Doc, Op } from '@scribex/core';
export { toMermaid } from '../../cli/src/mermaid.ts';

// ---------- edits ----------
export interface Edit { name: string; ops: Op[] }
export function edits(doc: Doc): Edit[] {
  const ids = [...doc.nodes.keys()].filter(id => !['initial', 'final', 'note'].includes(doc.nodes.get(id)!.shape));
  const mid = ids[Math.floor(ids.length / 2)], other = ids[Math.floor(ids.length / 3)], last = ids[ids.length - 1];
  const restyle = [...ids].reverse().find(id => doc.nodes.get(id)!.style?.role !== 'error') ?? last;
  const edge = [...doc.edges.values()][Math.floor(doc.edges.size / 2)];
  const out: Edit[] = [
    { name: 'add node + edge', ops: [
      { op: 'put_node', id: 'audit', label: 'Audit log | append-only', shape: 'box', style: { role: 'storage' } },
      { op: 'put_edge', id: `${mid}->audit`, from: mid, to: 'audit', label: 'writes', line: 'solid', arrow: 'end' },
    ] },
    { name: 'relabel', ops: [{ op: 'put_node', id: other, label: 'Renamed service | new description' }] },
    { name: 'restyle (role)', ops: [{ op: 'put_node', id: restyle, style: { role: 'error' } }] },
    { name: 'delete node', ops: [{ op: 'del_node', id: other }] },
  ];
  const target = edge && [last, ...[...ids].reverse()].find(t => t !== edge.to && t !== edge.from && !doc.edges.has(`${edge.from}->${t}`));
  if (edge && target) out.push({ name: 'rewire edge', ops: [{ op: 'del_edge', id: edge.id }, { op: 'put_edge', id: `${edge.from}->${target}`, from: edge.from, to: target, line: 'solid', arrow: 'end' }] });
  return out;
}

