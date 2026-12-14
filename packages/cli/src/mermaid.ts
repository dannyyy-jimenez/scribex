// dgm doc -> Mermaid source carrying the same information (labels, descriptions, groups, edge labels,
// semantic role colours via classDef/class/style/linkStyle). Used by `dgm render --mermaid` and the benchmarks.
import { cyclicGroupIds, type Doc } from '@scribex/core';
import { THEMES } from '@scribex/render-svg';

// ---------- Mermaid with the same information ----------
const MSHAPE: Record<string, [string, string]> = {
  box: ['[', ']'], round: ['(', ')'], pill: ['([', '])'], cylinder: ['[(', ')]'], circle: ['((', '))'],
  diamond: ['{', '}'], hexagon: ['{{', '}}'], note: ['[', ']'], text: ['[', ']'], initial: ['((', '))'], final: ['(((', ')))'],
};
const MDIR: Record<string, string> = { down: 'TD', right: 'LR', up: 'BT', left: 'RL' };
const CHART_TYPES = new Set(['heatmap', 'bubbles', 'pack', 'treemap', 'sunburst', 'force', 'sankey', 'density', 'voronoi', 'heatgraph']);

/** YAML double-quoted scalar. Plain `title: a: b #1` is not valid YAML (`:` and `#` break it, and a newline breaks out of the front matter). */
function yaml(s: string): string {
  return JSON.stringify(s);
}

export function toMermaid(doc: Doc): string {
  if (doc.meta.type === 'sequence') return toMermaidSequence(doc);
  const out: string[] = [];
  if (doc.meta.type && CHART_TYPES.has(doc.meta.type))
    out.push(`%% Scribex type ${doc.meta.type} is drawn as a flowchart here; weights and positions are not included`);
  out.push(`flowchart ${MDIR[doc.meta.direction ?? 'down'] ?? 'TD'}`);
  if (doc.meta.title) out.unshift(`---\ntitle: ${yaml(doc.meta.title)}\n---`);
  const lab = (s: string) => `"${s.replace(/"/g, '#quot;').replace(/ \| /, '<br/>')}"`;
  const node = (id: string, ind: string) => {
    const n = doc.nodes.get(id)!;
    const [o, c] = MSHAPE[n.shape] ?? MSHAPE.box;
    out.push(`${ind}${id}${o}${lab(n.label)}${c}`);
  };
  const cyclic = cyclicGroupIds(doc);
  const kids = new Map<string | undefined, string[]>();
  for (const [id, g] of doc.groups) {
    const p = g.parent && !cyclic.has(id) ? g.parent : undefined;
    const k = kids.get(p) ?? []; k.push(id); kids.set(p, k);
  }
  const groupNodes = new Map<string | undefined, string[]>();
  for (const [id, n] of doc.nodes) { const k = groupNodes.get(n.group) ?? []; k.push(id); groupNodes.set(n.group, k); }
  const seenG = new Set<string>();
  const emit = (g: string | undefined, ind: string) => {
    for (const id of groupNodes.get(g) ?? []) node(id, ind);
    for (const sg of kids.get(g) ?? []) {
      if (seenG.has(sg)) continue;
      seenG.add(sg);
      out.push(`${ind}subgraph ${sg}[${lab(doc.groups.get(sg)!.label)}]`);
      emit(sg, ind + '  ');
      out.push(`${ind}end`);
    }
  };
  emit(undefined, '  ');
  const linkStyles: string[] = [];
  let i = 0;
  for (const e of doc.edges.values()) {
    const arrow = e.line === 'dashed' ? (e.arrow === 'none' ? '-.-' : '-.->') : e.line === 'thick' ? (e.arrow === 'none' ? '===' : '==>') : e.arrow === 'none' ? '---' : '-->';
    const a = e.arrow === 'both' ? '<' + arrow : arrow;
    out.push(`  ${e.from} ${a}${e.label ? `|${lab(e.label)}|` : ''} ${e.to}`);
    const role = e.style?.role;
    const st: string[] = [];
    if (role && role !== 'external') st.push(`stroke:${THEMES.light.roles[role as 'api'].stroke}`);
    if (e.style?.highlight) st.push('stroke-width:3px');
    if (st.length) linkStyles.push(`  linkStyle ${i} ${st.join(',')}`);
    i++;
  }
  // sticky notes: dotted, arrowless links to what they annotate
  for (const [id, n] of doc.nodes) {
    if (n.shape !== 'note' || !n.style?.pin) continue;
    for (const t of n.style.pin.split(',').map(x => x.trim()).filter(x => doc.nodes.has(x))) {
      out.push(`  ${id} -.- ${t}`);
      linkStyles.push(`  linkStyle ${i++} stroke:${THEMES.light.note.stroke},stroke-dasharray:2 3`);
    }
  }
  // role styling (what the design system needs): classDef per used role, class assignments
  const byRole = new Map<string, string[]>();
  const hl: string[] = [];
  for (const [id, n] of doc.nodes) {
    const r = n.shape === 'note' ? 'note' : n.style?.role ?? (n.shape === 'cylinder' ? 'storage' : 'external');
    const k = byRole.get(r) ?? []; k.push(id); byRole.set(r, k);
    if (n.style?.highlight) hl.push(id);
  }
  for (const [r, ids] of byRole) {
    const c = r === 'note' ? THEMES.light.note : THEMES.light.roles[r as 'api'];
    out.push(`  classDef ${r} fill:${c.fill},stroke:${c.stroke}`);
    out.push(`  class ${ids.join(',')} ${r}`);
  }
  if (hl.length) out.push('  classDef highlight stroke-width:3px', `  class ${hl.join(',')} highlight`);
  for (const [id, g] of doc.groups) {
    const c = THEMES.light.roles[(g.style?.role ?? 'external') as 'api'];
    out.push(`  style ${id} fill:${c.fill},stroke:${c.stroke}${g.style?.highlight ? ',stroke-width:2px' : ',stroke-dasharray:5 4'}`);
  }
  out.push(...linkStyles);
  return out.join('\n') + '\n';
}

/** `type: sequence` docs as a Mermaid sequenceDiagram: groups become boxes, notes become `Note` lines and frames
 *  become loop/alt/opt/par/critical/break blocks (else/and sections included). */
function toMermaidSequence(doc: Doc): string {
  const out = ['sequenceDiagram'];
  if (doc.meta.title) out.unshift(`---\ntitle: ${yaml(doc.meta.title)}\n---`);
  // Mermaid treats `#` as a comment and `;` as a separator. Its own entity form keeps the characters (`#35;` is `#`).
  const clean = (s: string) => s.replace(/ \| /, '<br/>').replace(/#/g, '\u0000').replace(/;/g, '#59;').replace(/\u0000/g, '#35;');
  const isNote = (n: { shape: string; style?: Record<string, string> }) => n.shape === 'note' && !!n.style?.pin;
  let open: string | undefined;
  for (const n of doc.nodes.values()) {
    if (isNote(n)) continue;
    if (n.group !== open) {
      if (open) out.push('  end');
      if (n.group) out.push(`  box ${doc.groups.get(n.group)?.label ?? n.group}`);
      open = n.group;
    }
    out.push(`  ${open ? '  ' : ''}participant ${n.id} as ${clean(n.label)}`);
  }
  if (open) out.push('  end');

  const frame = (id?: string) => (id && doc.groups.get(id)?.style?.frame ? id : undefined);
  const chainOf = (id?: string): string[] => {
    const out: string[] = [];
    const seen = new Set<string>();
    let cur = id;
    while (cur && frame(cur) && !seen.has(cur)) {
      seen.add(cur);
      out.push(cur);
      cur = frame(doc.groups.get(cur)!.parent);
    }
    return out.reverse();
  };
  const section = (id: string) => ['else', 'and'].includes(doc.groups.get(id)!.style!.frame!);
  const after = new Map<string | undefined, string[]>();
  for (const [id, n] of doc.nodes) if (isNote(n)) {
    const k = n.style!.after && doc.edges.has(n.style!.after) ? n.style!.after : undefined;
    after.set(k, [...(after.get(k) ?? []), id]);
  }
  let chain: string[] = [];
  const pad = () => '  '.repeat(1 + chain.filter(f => !section(f)).length);
  const note = (id: string) => {
    const n = doc.nodes.get(id)!, t = n.style!.pin!.split(',').map(x => x.trim()).filter(x => doc.nodes.has(x));
    const side = n.style!.side, where = side === 'left' ? 'left of' : side === 'right' ? 'right of' : 'over';
    out.push(`${pad()}Note ${where} ${(where === 'over' ? t : t.slice(0, 1)).join(',')}: ${clean(n.label)}`);
  };
  const move = (next: string[]) => {
    let i = 0;
    while (i < chain.length && i < next.length && chain[i] === next[i]) i++;
    for (let j = chain.length - 1; j >= i; j--) {
      const f = chain[j];
      chain = chain.slice(0, j);
      if (!section(f)) out.push(`${pad()}end`);
    }
    for (let j = i; j < next.length; j++) {
      const g = doc.groups.get(next[j])!, kind = g.style!.frame!;
      if (section(next[j])) out.push(`${'  '.repeat(chain.filter(f => !section(f)).length)}${kind} ${clean(g.label)}`);
      chain = next.slice(0, j + 1);
      if (!section(next[j])) out.push(`${'  '.repeat(chain.filter(f => !section(f)).length)}${kind} ${clean(g.label)}`);
    }
  };
  for (const id of after.get(undefined) ?? []) note(id);
  for (const e of doc.edges.values()) {
    if (!doc.nodes.has(e.from) || !doc.nodes.has(e.to)) continue;
    move(chainOf(frame(e.style?.in)));
    out.push(`${pad()}${e.from}${e.line === 'dashed' ? '-->>' : '->>'}${e.to}: ${clean(e.label ?? ' ')}`);
    for (const id of after.get(e.id) ?? []) {
      move(chainOf(frame(doc.nodes.get(id)?.style?.in)));
      note(id);
    }
  }
  move([]);
  return out.join('\n') + '\n';
}
