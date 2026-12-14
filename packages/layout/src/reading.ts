import { diff, type Doc, type Edge } from '@scribex/core';
import { capPatch } from './hints.ts';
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

type Out = { to: string; edge: Edge };

function outsOf(doc: Doc): Map<string, Out[]> {
  const m = new Map<string, Out[]>();
  const add = (from: string, to: string, edge: Edge) => {
    if (!m.has(from)) m.set(from, []);
    m.get(from)!.push({ to, edge });
  };
  for (const e of doc.edges.values()) {
    if (e.arrow === 'none') continue;
    add(e.from, e.to, e);
    if (e.arrow === 'both' && e.from !== e.to) add(e.to, e.from, e);
  }
  return m;
}

function backEdges(doc: Doc, outs: Map<string, Out[]>): Set<Edge> {
  const color = new Map<string, number>();
  const found = new Set<Edge>();
  const dfs = (id: string) => {
    color.set(id, 1);
    for (const o of outs.get(id) ?? []) {
      const c = color.get(o.to) ?? 0;
      if (c === 1) found.add(o.edge);
      else if (c === 0) dfs(o.to);
    }
    color.set(id, 2);
  };
  for (const id of doc.nodes.keys()) if (!color.get(id)) dfs(id);
  return found;
}

/** Main path, plus how many branches and loops there are. Undefined when that would not be a sentence. */
function pathSummary(doc: Doc): { id: string; text: string } | undefined {
  if (doc.nodes.size < 2 || doc.nodes.size > 24 || !doc.edges.size) return;
  const outs = outsOf(doc);
  const back = backEdges(doc, outs);
  let branches = 0;
  for (const es of outs.values()) if (es.length >= 2) branches++;
  const loops = back.size;
  const show = (id: string) => {
    const n = doc.nodes.get(id);
    if (!n || n.shape === 'initial' || n.shape === 'final') return;
    return name(doc, id);
  };
  const indeg = new Map<string, number>();
  for (const id of doc.nodes.keys()) indeg.set(id, 0);
  for (const es of outs.values()) for (const o of es) if (!back.has(o.edge)) indeg.set(o.to, (indeg.get(o.to) ?? 0) + 1);
  const initial = [...doc.nodes.values()].find(n => n.shape === 'initial');
  const start = initial && (outs.get(initial.id)?.length) ? initial.id : ([...indeg].find(([, d]) => !d)?.[0] ?? [...doc.nodes.keys()][0]);
  const walk = (id: string, seen: Set<string>): string[] => {
    const edges = (outs.get(id) ?? []).filter(o => !back.has(o.edge) && !seen.has(o.to));
    const plain = edges.filter(o => doc.nodes.get(o.to)?.style?.role !== 'error');
    let best: string[] = [];
    for (const o of (plain.length ? plain : edges)) {
      seen.add(o.to);
      const rest = walk(o.to, seen);
      seen.delete(o.to);
      if (rest.length > best.length) best = rest;
    }
    return [id, ...best];
  };
  const shown = walk(start, new Set([start])).map(show).filter((s): s is string => !!s);
  if (shown.length < 2) return;
  const clip = shown.length <= 6 ? shown.join(' → ') : shown.slice(0, 3).join(' → ') + ' → … → ' + shown[shown.length - 1];
  const bits = [`Main path: ${clip}`];
  if (branches) bits.push(`${branches} ${branches === 1 ? 'branch' : 'branches'}`);
  if (loops) bits.push(`${loops} ${loops === 1 ? 'loop' : 'loops'}`);
  const text = bits.join(' · ');
  if (text.length > 240) return;
  return { id: start, text };
}

// One fully labelled fork, or — when the diagram branches or loops — the main path and a count.
// Never guess a missing edge condition, and skip the line when it would not read as a sentence.
export function decision(doc: Doc, previous?: string) {
  const cue = labeledDecision(doc, previous);
  // No labelled fork means no subtitle. A single short fork stays as written.
  // Several branches, or a loop, replace that fork with the main path and a count.
  if (!cue) return;
  const outs = outsOf(doc);
  let branches = 0;
  for (const es of outs.values()) if (es.length >= 2) branches++;
  const loops = backEdges(doc, outs).size;
  if (branches <= 1 && loops === 0 && cue.text.length <= 120) return cue;
  return pathSummary(doc);
}

function labeledDecision(doc: Doc, previous?: string) {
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
  if (doc.meta.type === 'force' && doc.edges.size > 0 && doc.nodes.size > 12)
    hints.push(`This force graph connects ${doc.nodes.size} nodes. Prefer a heatgraph or a flowchart once a connected graph grows past about 10 nodes.`);
  // Path and role hints are for flowcharts and state machines. On a heatgraph or a force graph they only repeat the edges.
  if (doc.meta.type && !['flowchart', 'flow', 'state'].includes(doc.meta.type)) return hints;
  // colour is the role, and a box without one draws neutral grey. Scribex never guesses a role from a name, so
  // when most boxes have none, say so: the author (often an agent) knows what each one is.
  // State machines use [round] for states; a role there is meaningless, so the hint stays quiet.
  if (doc.meta.type !== 'heatgraph' && doc.meta.type !== 'state') {
    const boxes = [...doc.nodes.values()].filter(n => !['text', 'note', 'diamond', 'circle', 'initial', 'final', 'cylinder'].includes(n.shape ?? '') && !n.style?.pin);
    const bare = boxes.filter(n => !n.style?.role);
    if (bare.length >= 3 && bare.length * 3 >= boxes.length * 2) {
      // compute is a valid stand-in so the lines apply as-is; the agent can swap the role before sending
      const lines = bare.map(n => `~ ${n.id} [role=compute]`);
      hints.push(`${bare.length} of ${boxes.length} boxes have no role, so they draw grey. Roles: api, compute, storage, infra, external, error.\n${capPatch(lines)}`);
    }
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
