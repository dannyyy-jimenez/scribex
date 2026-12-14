import { diff, type Doc, type Edge } from '@scribex/core';
import { splitLabel, textWidth, wrap } from './measure.ts';
import type { Scene } from './types.ts';

// Keep source spelling and IDs intact. Only split identifier-like fallback labels.
export function displayDoc(doc: Doc) {
  let nodes: Doc['nodes'] | undefined;
  const used = new Set([...doc.nodes.values()].map(n => n.label));
  for (const n of doc.nodes.values()) {
    if (n.label !== n.id || !/^[a-zA-Z][a-zA-Z0-9_-]+$/.test(n.id)) continue;
    const label = n.id.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
    if (!label || used.has(label)) continue;
    used.add(label);
    nodes ??= new Map(doc.nodes);
    nodes.set(n.id, { ...n, label });
  }
  return nodes ? { ...doc, nodes } : doc;
}

const name = (d: Doc, id: string) => splitLabel(d.nodes.get(id)?.label ?? id).title;

// Repeat just one fully labelled decision. Never guess a missing edge condition.
export function decision(doc: Doc, previous?: string) {
  const outgoing = new Map<string, Edge[]>();
  for (const e of doc.edges.values()) {
    if (!outgoing.has(e.from)) outgoing.set(e.from, []);
    outgoing.get(e.from)!.push(e);
  }
  let chosen: string | undefined, best = -1;
  for (const [id, edges] of outgoing) {
    if (doc.nodes.size > 40 && !doc.nodes.get(id)?.style?.highlight) continue;
    if (edges.length < 2 || edges.length > 4 || edges.some(e => !e.label || e.arrow !== 'end')) continue;
    if (new Set(edges.map(e => e.label)).size < 2) continue;
    const score = (doc.nodes.get(id)?.style?.highlight ? 4 : 0) + (id === previous ? 2 : 0) +
      (edges.some(e => e.style?.role === 'error') ? 1 : 0);
    if (score > best) { chosen = id; best = score; }
  }
  if (!chosen) return;
  const targets = new Map<string, string[]>();
  for (const e of outgoing.get(chosen)!) {
    if (!targets.has(e.label!)) targets.set(e.label!, []);
    targets.get(e.label!)!.push(name(doc, e.to));
  }
  const items = [...targets].map(([key, dest]) => key + ' → ' + dest.join(' + '));
  const text = name(doc, chosen) + '   ·   ' + items.join('   /   ');
  if (text.length <= 150 && !text.includes('\n')) return { id: chosen, text };
}

function changes(a: Doc, b: Doc, scene: Scene) {
  const ops = diff(a, b);
  if (!ops.length) return [];
  const nodes = new Set<string>(), edges = new Set<string>(), groups = new Set<string>();
  const lines: string[] = [];
  for (const op of ops) {
    if (op.op === 'set_meta') { lines.push('Updated ' + op.key); continue; }
    const id = op.id;
    if (op.op === 'del_node') lines.push('Removed ' + name(a, id));
    if (op.op === 'del_group') lines.push('Removed group ' + a.groups.get(id)!.label);
    if (op.op === 'put_node') {
      nodes.add(id);
      const old = a.nodes.get(id), next = b.nodes.get(id)!;
      if (!old) lines.push('Added ' + name(b, id));
      else if (old.label !== next.label) {
        // name the change in words: the raw `Title | description` syntax never reaches the summary
        const from = splitLabel(old.label), to = splitLabel(next.label);
        const flat = (t: string) => t.replace(/\s*\n\s*/g, ' ');
        lines.push(from.title !== to.title ? 'Renamed ' + flat(from.title) + ' → ' + flat(to.title) :
          flat(to.title) + ' · ' + (!from.desc ? 'added ' + flat(to.desc!) : !to.desc ? 'removed ' + flat(from.desc) :
            flat(from.desc) + ' → ' + flat(to.desc)));
      }
      else if (old.style?.value !== next.style?.value)
        lines.push(name(b, id) + '  ' + (old.style?.value ?? '—') + ' → ' + (next.style?.value ?? '—'));
      else lines.push('Updated ' + name(b, id));
    }
    if (op.op === 'put_group') {
      groups.add(id);
      lines.push((a.groups.has(id) ? 'Updated group ' : 'Added group ') + b.groups.get(id)!.label);
    }
    if (op.op === 'put_edge' || op.op === 'del_edge') {
      const remove = op.op === 'del_edge', d = remove ? a : b;
      const e = d.edges.get(id)!;
      edges.add(id);
      lines.push((remove ? 'Removed ' : a.edges.has(id) ? 'Updated ' : 'Added ') +
        name(d, e.from) + (e.arrow === 'end' ? ' → ' : e.arrow === 'both' ? ' ↔ ' : ' — ') + name(d, e.to) + (e.label ? ' (' + e.label + ')' : ''));
    }
  }
  for (const n of scene.nodes) if (nodes.has(n.id) || (n.mark?.branch && groups.has(n.id.slice(6))))
    n.style = { ...n.style, highlight: 'true' };
  for (const e of scene.edges) if (edges.has(e.id)) e.style = { ...e.style, highlight: 'true' };
  for (const g of scene.groups) if (groups.has(g.id)) g.style = { ...g.style, highlight: 'true' };
  return lines.length <= 3 ? lines : [...lines.slice(0, 2), `+ ${lines.length - 2} more changes`];
}

export function caption(scene: Scene, source: Doc, cue?: ReturnType<typeof decision>, before?: Doc) {
  const summary = before ? changes(before, source, scene) : [];
  if (cue) scene.decisionId = cue.id;
  const lines = summary.length ? summary : cue ? [cue.text] : [];
  if (!lines.length) return;
  const width = Math.max(scene.width - 64, 360);
  scene.guide = lines.flatMap(line => wrap(line, width, 14, true));
  for (const line of scene.guide) scene.width = Math.max(scene.width, Math.ceil(textWidth(line, 14, true)) + 64);
}

/** Author feedback on missing information. Never invent causality or domain facts. */
export function readingHints(doc: Doc, scene: Scene): string[] {
  const hints: string[] = [];
  const hidden = scene.nodes.filter(n => ((n.mark && !n.mark.branch) || n.site) && !n.lines.length).length;
  if (hidden) hints.push(`${hidden} ${hidden === 1 ? 'label' : 'labels'} hidden at this scale. Split the view for print.`);
  if (!doc.meta.title && doc.nodes.size >= 5) hints.push('Give the diagram a title that states the main takeaway or question.');
  if (doc.meta.type && !['flowchart', 'flow', 'heatgraph'].includes(doc.meta.type)) return hints;
  const choices = new Map<string, Edge[]>();
  for (const e of doc.edges.values()) {
    if (!choices.has(e.from)) choices.set(e.from, []);
    choices.get(e.from)!.push(e);
  }
  for (const [id, edges] of choices) {
    if (edges.length < 2 || !edges.some(e => !e.label)) continue;
    if (doc.nodes.get(id)?.shape === 'diamond' || edges.some(e => e.label || e.style?.role === 'error')) {
      hints.push(`Label the outgoing paths at ${id} with known conditions or actions.`);
      if (hints.length >= 3) break;
    }
  }
  return hints;
}
