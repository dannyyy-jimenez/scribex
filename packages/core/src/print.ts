import type { Doc, Edge, Group, Node, Op, Style } from './types.ts';
import { CHART_KEYS, META_KEYS, PLAN_KEYS } from './types.ts';
import { cyclicGroupIds } from './groups.ts';

const ID_RE = /^[A-Za-z0-9_][\w.-]*$/;

export function quote(s: string): string {
  // `#` followed by whitespace is a comment, so a label that contains ` # ` must be quoted. `#42` and `#hot` are text.
  const needs = s === '' || s !== s.trim() || /["\n\[\]]|(^|\s)#(\s|$)|^-\s|%%|\s\/\/|^\/\/|;$|\\|\{$/.test(s) || /\]$/.test(s);
  return needs ? JSON.stringify(s) : s;
}

function styleAttrs(style: Record<string, string | null> | undefined): string[] {
  if (!style) return [];
  return Object.keys(style).sort().map(k => {
    const v = style[k];
    const flag = k === 'bold' || k === 'dashed' || k === 'highlight' || k === 'soft';
    if (flag && v === 'true') return k;
    if (flag && v === null) return `-${k}`;
    if ((k === 'role' || k === 'mark') && v) return v; // canonical role names and chart marks are bare words
    return `${k}=${v === null ? '' : /[\s,\]"]/.test(v) ? JSON.stringify(v) : v}`;
  });
}

export function arrowToken(e: Pick<Edge, 'line' | 'arrow'>): string {
  const body = e.line === 'dashed' ? '-.-' : e.line === 'thick' ? '==' : '-';
  if (e.arrow === 'none') return e.line === 'solid' ? '--' : body;
  if (e.arrow === 'both') return `<${body}>`;
  return `${body}>`;
}

/** ids that collide with reserved words are quoted so they parse as nodes */
let inIntent = false, inChart = false;
const fmtId = (id: string) => {
  const k = id.toLowerCase();
  return (META_KEYS as readonly string[]).includes(k) && (inIntent || !PLAN_KEYS.includes(k)) && (inChart || !CHART_KEYS.includes(k)) ? JSON.stringify(id) : id;
};

const KEYWORD_IDS = new Set(['end', 'group', 'subgraph']);

function nodeLine(n: Pick<Node, 'id'> & Partial<Node>, forceLabel = false): string {
  let s = fmtId(n.id);
  if (n.label !== undefined && (forceLabel || n.label !== n.id)) s += `: ${quote(n.label)}`;
  const attrs: string[] = [];
  if (n.shape && (forceLabel || n.shape !== 'box')) attrs.push(n.shape);
  attrs.push(...styleAttrs(n.style));
  if (attrs.length) s += ` [${attrs.join(', ')}]`;
  if (KEYWORD_IDS.has(s)) s += `: ${s}`; // keywords on their own line
  return s;
}

function edgeLine(e: Pick<Edge, 'from' | 'to' | 'line' | 'arrow'> & { label?: string | null; style?: Record<string, string | null> }): string {
  let s = `${e.from} ${arrowToken(e)} ${e.to}`;
  if (e.label === null) s += ':';
  else if (e.label !== undefined) s += `: ${quote(e.label)}`;
  const attrs = styleAttrs(e.style);
  if (attrs.length) s += ` [${attrs.join(', ')}]`;
  return s;
}

function groupHead(g: Pick<Group, 'id'> & { label?: string }, force = false): string {
  return g.label !== undefined && (force || g.label !== g.id) ? `group ${g.id}: ${quote(g.label)}` : `group ${g.id}`;
}

const NOTE_WORD: Record<string, string> = { over: 'over', left: 'left of', right: 'right of', top: 'above', bottom: 'below' };
const FRAME_KINDS = new Set(['loop', 'alt', 'opt', 'par', 'critical', 'break']);
const SECTION_KINDS = new Set(['else', 'and']);

/** A note that prints as `note [id] on|over|... targets: text` (style is only pin/side/after, no group). */
function sugarNote(n: Node, sequence: boolean): boolean {
  if (n.shape !== 'note' || !n.style?.pin || n.group) return false;
  for (const k in n.style) if (k !== 'pin' && k !== 'side' && !(sequence && (k === 'after' || k === 'in'))) return false;
  return (!n.style.side || n.style.side in NOTE_WORD) && !/[:\n]/.test(n.style.pin);
}

/**
 * The message flow of a sequence diagram written the way people write it: frames as `alt … { } else … { }`
 * blocks and notes as `note over …` lines after the message they follow. Ids the parser would generate itself
 * (note1, else1, ...) are left out. Returns undefined when the doc cannot be written this way exactly, and the
 * caller falls back to the attribute form.
 */
function sequenceFlow(doc: Doc, used: Set<string>, notes: Node[]): string[] | undefined {
  const frameOf = (id?: string) => (id && doc.groups.get(id)?.style?.frame ? id : undefined);
  for (const g of doc.groups.values()) if (g.style?.frame) {
    const k = g.style.frame;
    if (Object.keys(g.style).length !== 1 || !(FRAME_KINDS.has(k) || SECTION_KINDS.has(k)) || /[{}\n]/.test(g.label)) return undefined;
    if (SECTION_KINDS.has(k) ? !frameOf(g.parent) || SECTION_KINDS.has(doc.groups.get(g.parent!)!.style!.frame!) : g.parent && !frameOf(g.parent)) return undefined;
  }
  for (const n of doc.nodes.values()) if (n.group && frameOf(n.group)) return undefined;
  const chainOf = (id?: string): string[] => {
    const out: string[] = [];
    const seen = new Set<string>();
    let cur = id;
    while (cur && frameOf(cur) && !seen.has(cur)) {
      seen.add(cur);
      out.push(cur);
      cur = frameOf(doc.groups.get(cur)!.parent);
    }
    return out.reverse();
  };
  const isSection = (id: string) => SECTION_KINDS.has(doc.groups.get(id)!.style!.frame!);
  const fresh = (prefix: string) => { let k = 1; while (used.has(prefix + k)) k++; return prefix + k; };
  const out: string[] = [];
  let chain: string[] = [], depth = 0;
  const closed = new Set<string>();
  const head = (id: string) => {
    const g = doc.groups.get(id)!, kind = g.style!.frame!;
    const auto = fresh(kind) === id && !g.label.includes(':');
    used.add(id);
    return `${kind} ${auto ? '' : `${id}: `}${quote(g.label)}`.trimEnd();
  };
  // The parser's stack holds a section in place of its owner, so an owner and its open section share one brace.
  const close = (frames: string[]) => {
    for (let k = frames.length - 1; k >= 0; k--) {
      const f = frames[k];
      closed.add(f);
      if (isSection(f)) { closed.add(frames[k - 1]); k--; } // its owner goes with it
      depth--; out.push(`${'  '.repeat(depth)}}`);
    }
  };
  const move = (next: string[]): boolean => {
    let i = 0;
    while (i < chain.length && i < next.length && chain[i] === next[i]) i++;
    const closing = chain.slice(i);
    if (i < next.length && isSection(next[i])) {
      // into a section of next[i-1]: from its first branch (closing anything nested there), or from a sibling section
      if (closing.length && isSection(closing[0])) { close(closing.slice(1)); closed.add(closing[0]); }
      else close(closing);
      if (closed.has(next[i])) return false;
      closed.add(next[i - 1]); // the owner's first branch is over
      out.push(`${'  '.repeat(depth - 1)}} ${head(next[i])} {`);
      i++;
    } else {
      if (closing.length && isSection(closing[0])) return false; // back into an owner's first branch
      close(closing);
    }
    for (let j = i; j < next.length; j++) {
      const f = next[j];
      if (closed.has(f)) return false;
      if (isSection(f)) out.push(`${'  '.repeat(depth - 1)}} ${head(f)} {`);
      else { out.push(`${'  '.repeat(depth)}${head(f)} {`); depth++; }
    }
    chain = next;
    return true;
  };
  const after = new Map<string | undefined, Node[]>();
  for (const n of notes) {
    const k = n.style!.after;
    if (k !== undefined && !doc.edges.has(k)) return undefined;
    after.set(k, [...(after.get(k) ?? []), n]);
  }
  const noteLine = (n: Node) => {
    const auto = fresh('note') === n.id;
    used.add(n.id);
    const word = n.style!.side ? NOTE_WORD[n.style!.side] : 'on';
    return `${'  '.repeat(depth)}note ${auto ? '' : n.id + ' '}${word} ${n.style!.pin!.split(',').map(t => fmtId(t.trim())).join(', ')}: ${quote(n.label)}`;
  };
  for (const n of after.get(undefined) ?? []) out.push(noteLine(n));
  for (const e of doc.edges.values()) {
    const fid = e.style?.in;
    if (fid !== undefined && !frameOf(fid)) return undefined;
    if (!move(chainOf(fid))) return undefined;
    const { in: _in, ...rest } = e.style ?? {};
    out.push('  '.repeat(depth) + edgeLine({ ...e, style: Object.keys(rest).length ? rest : undefined }));
    used.add(e.id);
    for (const n of after.get(e.id) ?? []) {
      // a note written after a frame has closed has no `in`; print it outside the frame
      if (!move(chainOf(frameOf(n.style?.in)))) return undefined;
      out.push(noteLine(n));
    }
  }
  if (!move([])) return undefined;
  for (const g of doc.groups.values()) if (g.style?.frame && !used.has(g.id)) return undefined; // a frame with no messages
  return out;
}

/**
 * Edge lines, folding runs of consecutive edges that differ only in their target (`a -> b, c`) or only in their
 * source (`a, b -> c`). The parser expands both back to the same edges in the same order with the same ids.
 */
function edgeLines(edges: Edge[]): string[] {
  const out: string[] = [];
  const same = (a: Edge, b: Edge) => arrowToken(a) === arrowToken(b) && a.label === b.label && styleAttrs(a.style).join() === styleAttrs(b.style).join();
  const plain = (id: string) => ID_RE.test(id);
  for (let i = 0; i < edges.length;) {
    const e = edges[i];
    let j = i + 1;
    const ends = new Set<string>([e.to]);
    const fold = plain(e.from) && plain(e.to);
    // fan-out: same source
    while (fold && j < edges.length && edges[j].from === e.from && same(e, edges[j]) && plain(edges[j].to) && !ends.has(edges[j].to)) ends.add(edges[j++].to);
    if (j > i + 1) { out.push(edgeLine({ ...e, to: [...ends].join(', ') })); i = j; continue; }
    // fan-in: same target
    const starts = new Set<string>([e.from]);
    while (fold && j < edges.length && edges[j].to === e.to && same(e, edges[j]) && plain(edges[j].from) && !starts.has(edges[j].from)) starts.add(edges[j++].from);
    if (j > i + 1) { out.push(edgeLine({ ...e, from: [...starts].join(', ') })); i = j; continue; }
    out.push(edgeLine(e)); i++;
  }
  return out;
}

/** Canonical text form. print(parse(print(d))) === print(d). Notes and sequence frames use their sugar when exact. */
export function print(doc: Doc): string {
  inIntent = !!doc.meta.intent;
  inChart = doc.meta.type === 'chart';
  const out: string[] = [];
  const metaKeys = [...META_KEYS.filter(k => k in doc.meta), ...Object.keys(doc.meta).filter(k => !(META_KEYS as readonly string[]).includes(k)).sort()];
  for (const k of metaKeys) out.push(`${k}: ${quote(doc.meta[k])}`);
  if (out.length) out.push('');

  const sequence = doc.meta.type === 'sequence';
  const notes = [...doc.nodes.values()].filter(n => sugarNote(n, sequence));
  const skipNode = new Set(notes.map(n => n.id)), skipGroup = new Set<string>();
  let flow: string[] | undefined;
  if (sequence) {
    // the parser's id set at the point the flow starts: every declared node and participant group
    const used = new Set<string>();
    for (const n of doc.nodes.values()) if (!skipNode.has(n.id)) used.add(n.id);
    for (const g of doc.groups.values()) if (!g.style?.frame) used.add(g.id);
    flow = sequenceFlow(doc, used, notes);
    if (flow) { for (const g of doc.groups.values()) if (g.style?.frame) skipGroup.add(g.id); }
    else skipNode.clear();
  } else if (notes.some(n => n.style?.after)) skipNode.clear();

  const cyclic = cyclicGroupIds(doc);
  const byGroup = new Map<string | undefined, Node[]>();
  for (const n of doc.nodes.values()) {
    if (skipNode.has(n.id)) continue;
    const g = n.group && doc.groups.has(n.group) ? n.group : undefined;
    if (!byGroup.has(g)) byGroup.set(g, []);
    byGroup.get(g)!.push(n);
  }
  const childGroups = new Map<string | undefined, Group[]>();
  for (const g of doc.groups.values()) {
    if (skipGroup.has(g.id)) continue;
    // a parent cycle has no root; print those groups as siblings and keep parent= so nothing is dropped
    const p = g.parent && doc.groups.has(g.parent) && !cyclic.has(g.id) ? g.parent : undefined;
    if (!childGroups.has(p)) childGroups.set(p, []);
    childGroups.get(p)!.push(g);
  }
  for (const n of byGroup.get(undefined) ?? []) out.push(nodeLine(n));
  const emitGroup = (g: Group, ind: string) => {
    const attrs = styleAttrs(g.style);
    if (cyclic.has(g.id) && g.parent) attrs.push(`parent=${g.parent}`);
    out.push(`${ind}${groupHead(g)}${attrs.length ? ` [${attrs.join(', ')}]` : ''} {`);
    for (const n of byGroup.get(g.id) ?? []) out.push(ind + '  ' + nodeLine(n));
    for (const c of childGroups.get(g.id) ?? []) emitGroup(c, ind + '  ');
    out.push(`${ind}}`);
  };
  const top = childGroups.get(undefined) ?? [];
  // Cyclic groups are roots here. Creating a missing parent inserts it first, so sort those ids or print is not idempotent.
  const cyclicTops = top.filter(g => cyclic.has(g.id)).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  let cyclicI = 0;
  const ordered = top.map(g => (cyclic.has(g.id) ? cyclicTops[cyclicI++] : g));
  if (ordered.length && out.length && out[out.length - 1] !== '') out.push('');
  for (const g of ordered) emitGroup(g, '');
  const body = flow ?? edgeLines([...doc.edges.values()]);
  if (body.length && out.length && out[out.length - 1] !== '') out.push('');
  out.push(...body);
  if (!sequence && skipNode.size) {
    // flowchart notes: generated ids (note1, note2, ...) are left out when the parser would produce the same ones
    const used = new Set<string>([...doc.nodes.keys()].filter(id => !skipNode.has(id)));
    for (const g of doc.groups.keys()) used.add(g);
    for (const e of doc.edges.keys()) used.add(e);
    if (out.length && out[out.length - 1] !== '') out.push('');
    for (const n of notes) {
      let k = 1; while (used.has('note' + k)) k++;
      const auto = 'note' + k === n.id;
      used.add(n.id);
      const word = n.style!.side ? NOTE_WORD[n.style!.side] : 'on';
      out.push(`note ${auto ? '' : n.id + ' '}${word} ${n.style!.pin!.split(',').map(t => fmtId(t.trim())).join(', ')}: ${quote(n.label)}`);
    }
  }
  return out.join('\n') + '\n';
}

/** Render ops as a patch in the DSL. `base` (the doc the patch applies to) only picks +/~ prefixes. */
export function printPatch(ops: readonly Op[], opts: { base?: Doc; baseHash?: string } = {}): string {
  const out: string[] = [];
  if (opts.baseHash) out.push(`@base ${opts.baseHash}`);
  // planning keys read as settings only while an intent is named: set the intent before them, remove it after them
  const intentOp = (o: Op) => o.op === 'set_meta' && o.key === 'intent';
  ops = [...ops.filter(o => intentOp(o) && o.op === 'set_meta' && o.value !== null), ...ops.filter(o => !intentOp(o)), ...ops.filter(o => intentOp(o) && o.op === 'set_meta' && o.value === null)];
  inIntent = !!opts.base?.meta.intent || ops.some(o => o.op === 'set_meta' && o.key === 'intent' && o.value !== null);
  inChart = opts.base?.meta.type === 'chart' || ops.some(o => o.op === 'set_meta' && o.key === 'type' && o.value === 'chart');
  for (const o of ops) {
    switch (o.op) {
      case 'set_meta':
        out.push(o.value === null ? `- ${o.key}` : `${o.key}: ${quote(o.value)}`);
        break;
      case 'put_group': {
        const attrs = styleAttrs(o.style);
        if (o.parent !== undefined) attrs.push(`parent=${o.parent ?? ''}`);
        out.push(`${opts.base?.groups.has(o.id) ? '~' : '+'} ${groupHead(o, true)}${attrs.length ? ` [${attrs.join(', ')}]` : ''}`);
        break;
      }
      case 'del_group': out.push(`- group ${o.id}`); break;
      case 'put_node': {
        // An id that is also a keyword (end, group, subgraph) cannot stand alone on a line, so nodeLine writes
        // `end: end`, which would set the label. When this patch leaves the label alone, write the current one.
        const label = o.label ?? (KEYWORD_IDS.has(o.id) ? opts.base?.nodes.get(o.id)?.label : undefined);
        let s = nodeLine({ id: o.id, label, shape: o.shape, style: o.style as Style }, !!opts.base?.nodes.has(o.id));
        if (o.group !== undefined) s = s.endsWith(']') ? s.slice(0, -1) + `, group=${o.group ?? ''}]` : s + ` [group=${o.group ?? ''}]`;
        out.push(`${opts.base?.nodes.has(o.id) ? '~' : '+'} ${s}`);
        break;
      }
      case 'del_node': out.push(`- ${fmtId(o.id)}`); break;
      case 'put_edge': {
        const prefix = opts.base?.edges.has(o.id) ? '~' : '+';
        const nth = /#(\d+)$/.exec(o.id)?.[1];
        out.push(`${prefix} ${edgeLine({ from: o.from, to: nth ? `${o.to}#${nth}` : o.to, line: o.line ?? 'solid', arrow: o.arrow ?? 'end', label: o.label, style: o.style })}`);
        break;
      }
      case 'del_edge': {
        const m = /^(.+)->(.+)$/.exec(o.id);
        out.push(m && !o.id.includes('#') && ID_RE.test(m[1]) && ID_RE.test(m[2]) ? `- ${m[1]} -> ${m[2]}` : `- ${o.id}`);
        break;
      }
    }
  }
  return out.join('\n') + '\n';
}
