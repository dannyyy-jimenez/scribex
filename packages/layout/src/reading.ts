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

type Change = { kind: 'added' | 'removed' | 'changed'; text: string };
const VERB = { added: 'Added ', removed: 'Removed ', changed: '' } as const;

function changes(a: Doc, b: Doc, scene: Scene): Change[] {
  const ops = diff(a, b);
  if (!ops.length) return [];
  const nodes = new Set<string>(), edges = new Set<string>(), groups = new Set<string>();
  const out: Change[] = [];
  const add = (kind: Change['kind'], text: string) => out.push({ kind, text });
  const flat = (t: string) => t.replace(/\s*\n\s*/g, ' ');
  for (const op of ops) {
    if (op.op === 'set_meta') { add('changed', 'Updated ' + op.key); continue; }
    const id = op.id;
    if (op.op === 'del_node') add('removed', name(a, id));
    if (op.op === 'del_group') add('removed', 'group ' + a.groups.get(id)!.label);
    if (op.op === 'put_node') {
      nodes.add(id);
      const old = a.nodes.get(id), next = b.nodes.get(id)!;
      if (!old) add('added', name(b, id));
      else if (old.label !== next.label) {
        // name the change in words: the raw `Title | description` syntax never reaches the summary
        const from = splitLabel(old.label), to = splitLabel(next.label);
        add('changed', from.title !== to.title ? 'Renamed ' + flat(from.title) + ' → ' + flat(to.title) :
          flat(to.title) + ' · ' + (!from.desc ? 'added ' + flat(to.desc!) : !to.desc ? 'removed ' + flat(from.desc) :
            flat(from.desc) + ' → ' + flat(to.desc)));
      }
      else if (old.style?.value !== next.style?.value)
        add('changed', name(b, id) + ' · ' + (old.style?.value ?? '—') + ' → ' + (next.style?.value ?? '—'));
      else add('changed', 'Updated ' + name(b, id));
    }
    if (op.op === 'put_group') {
      groups.add(id);
      if (a.groups.has(id)) add('changed', 'Updated group ' + b.groups.get(id)!.label);
      else add('added', 'group ' + b.groups.get(id)!.label);
    }
    if (op.op === 'put_edge' || op.op === 'del_edge') {
      const remove = op.op === 'del_edge', d = remove ? a : b;
      const e = d.edges.get(id)!;
      edges.add(id);
      const link = name(d, e.from) + (e.arrow === 'end' ? ' → ' : e.arrow === 'both' ? ' ↔ ' : ' — ') + name(d, e.to) + (e.label ? ' (' + e.label + ')' : '');
      if (remove) add('removed', link);
      else if (a.edges.has(id)) add('changed', 'Updated ' + link);
      else add('added', link);
    }
  }
  for (const n of scene.nodes) if (nodes.has(n.id) || (n.mark?.branch && groups.has(n.id.slice(6))))
    n.style = { ...n.style, highlight: 'true' };
  for (const e of scene.edges) if (edges.has(e.id)) e.style = { ...e.style, highlight: 'true' };
  for (const g of scene.groups) if (groups.has(g.id)) g.style = { ...g.style, highlight: 'true' };
  return out;
}

/** caption type: 13px regular, a 22px marker column before change lines */
const SIZE = 13, MARK = 22, MAX_CHANGES = 4;

export function caption(scene: Scene, source: Doc, cue?: ReturnType<typeof decision>, before?: Doc) {
  const summary = before ? changes(before, source, scene) : [];
  if (cue) scene.decisionId = cue.id;
  if (!summary.length && !cue) return;
  const width = Math.max(scene.width - 64, 360);
  if (summary.length) {
    const shown = summary.length <= MAX_CHANGES ? summary : summary.slice(0, MAX_CHANGES - 1);
    scene.changes = shown.map(c => ({ kind: c.kind, lines: wrap(c.text, width - MARK, SIZE) }));
    if (shown.length < summary.length) scene.changes.push({ kind: 'more', lines: [`and ${summary.length - shown.length} more`] });
    // plain text for readers without the drawing (alt text, logs): the verb stands in for the marker
    scene.guide = summary.slice(0, shown.length).map(c => VERB[c.kind] + c.text);
    if (shown.length < summary.length) scene.guide.push(`+ ${summary.length - shown.length} more changes`);
    for (const c of scene.changes) for (const line of c.lines)
      scene.width = Math.max(scene.width, Math.ceil(textWidth(line, SIZE)) + MARK + 64);
  } else {
    scene.guide = wrap(cue!.text, width, SIZE);
    for (const line of scene.guide) scene.width = Math.max(scene.width, Math.ceil(textWidth(line, SIZE)) + 64);
  }
}

/** Author feedback on missing information. Never invent causality or domain facts. */
export function readingHints(doc: Doc, scene: Scene): string[] {
  const hints: string[] = [];
  const hidden = scene.nodes.filter(n => ((n.mark && !n.mark.branch) || n.site) && !n.lines.length).length;
  if (hidden) hints.push(`${hidden} ${hidden === 1 ? 'label' : 'labels'} hidden at this scale. Split the view for print.`);
  if (!doc.meta.title && doc.nodes.size >= 5) hints.push('Give the diagram a title that states the main takeaway or question.');
  if (doc.meta.type && !['flowchart', 'flow', 'state', 'heatgraph'].includes(doc.meta.type)) return hints;
  // colour is the role, and a box without one draws neutral grey. Scribex never guesses a role from a name, so
  // when most boxes have none, say so: the author (often an agent) knows what each one is.
  // State machines use [round] for states; a role there is meaningless, so the hint stays quiet.
  if (doc.meta.type !== 'heatgraph' && doc.meta.type !== 'state') {
    const boxes = [...doc.nodes.values()].filter(n => !['text', 'note', 'diamond', 'circle', 'initial', 'final', 'cylinder'].includes(n.shape ?? '') && !n.style?.pin);
    const bare = boxes.filter(n => !n.style?.role);
    if (bare.length >= 3 && bare.length * 3 >= boxes.length * 2)
      hints.push(`${bare.length} of ${boxes.length} boxes have no role, so they draw grey. Tag what each one is (api, compute, storage, infra, external, error), e.g. ~ ${bare[0].id} [compute]`);
  }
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
