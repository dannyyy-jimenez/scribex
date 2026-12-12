import type { Doc } from './types.ts';

/**
 * Structural questions answered by the engine, so an agent does not have to read a whole diagram and trace
 * edges in its head. Edges follow their arrows: `a -> b` means a uses b. Edges drawn with arrows at both ends
 * or with none count in both directions. Notes and free text are not part of the system and are skipped.
 * Every answer is deterministic: ties break by declaration order and lists are sorted.
 */

export interface Hop { from: string; to: string; label?: string }
export interface QueryOptions { avoid?: string[]; depth?: number }

const outside = new Set(['note', 'text']);

/** Directed adjacency over system nodes, in declaration order. */
function graph(doc: Doc) {
  const down = new Map<string, Hop[]>(), up = new Map<string, Hop[]>();
  for (const n of doc.nodes.values()) if (!outside.has(n.shape)) { down.set(n.id, []); up.set(n.id, []); }
  const add = (from: string, to: string, label?: string) => {
    if (!down.has(from) || !down.has(to)) return;
    down.get(from)!.push({ from, to, label });
    up.get(to)!.push({ from, to, label });
  };
  for (const e of doc.edges.values()) {
    add(e.from, e.to, e.label);
    if (e.arrow !== 'end' && e.from !== e.to) add(e.to, e.from, e.label);
  }
  return { down, up };
}

/** Node ids for a list of node or group ids. Groups expand to every system node inside them, nested included. */
export function resolve(doc: Doc, ids: string[]): string[] {
  const out: string[] = [];
  const unknown: string[] = [];
  for (const id of ids) {
    const node = doc.nodes.get(id);
    if (node && !outside.has(node.shape)) { out.push(id); continue; }
    if (doc.groups.has(id)) {
      const inside = (g: string | undefined): boolean => !!g && (g === id || inside(doc.groups.get(g)?.parent));
      for (const n of doc.nodes.values()) if (!outside.has(n.shape) && inside(n.group)) out.push(n.id);
      continue;
    }
    unknown.push(id);
  }
  if (unknown.length) throw Error('Unknown node or group: ' + unknown.join(', ') + '. The outline lists every id.');
  return [...new Set(out)];
}

function walk(edges: Map<string, Hop[]>, next: (h: Hop) => string, start: string[], opts: QueryOptions, doc: Doc) {
  const avoid = new Set(resolve(doc, opts.avoid ?? []));
  const hops = new Map<string, number>();
  let frontier = start.filter(id => !avoid.has(id));
  const seen = new Set(frontier);
  for (let d = 1; frontier.length && (opts.depth === undefined || d <= opts.depth); d++) {
    const following: string[] = [];
    for (const id of frontier) for (const h of edges.get(id)!) {
      const n = next(h);
      if (seen.has(n) || avoid.has(n)) continue;
      seen.add(n); hops.set(n, d); following.push(n);
    }
    frontier = following;
  }
  return hops;
}

/** Everything that depends on `ids`, directly or through other nodes: what breaks if they go down. */
export function impact(doc: Doc, ids: string[], opts: QueryOptions = {}): Map<string, number> {
  const start = resolve(doc, ids);
  const hops = walk(graph(doc).up, h => h.from, start, opts, doc);
  for (const id of start) hops.delete(id);
  return hops;
}

/** Everything `ids` rely on, directly or through other nodes. */
export function depends(doc: Doc, ids: string[], opts: QueryOptions = {}): Map<string, number> {
  const start = resolve(doc, ids);
  const hops = walk(graph(doc).down, h => h.to, start, opts, doc);
  for (const id of start) hops.delete(id);
  return hops;
}

/** A shortest path from any of `from` to any of `to`, following arrows and never entering `avoid`; null if none. */
export function path(doc: Doc, from: string[], to: string[], opts: QueryOptions = {}): Hop[] | null {
  const { down } = graph(doc);
  const avoid = new Set(resolve(doc, opts.avoid ?? []));
  const goal = new Set(resolve(doc, to));
  const start = resolve(doc, from).filter(id => !avoid.has(id));
  const via = new Map<string, Hop | null>(start.map(id => [id, null]));
  const done = (id: string) => {
    const hops: Hop[] = [];
    for (let h = via.get(id); h; h = via.get(h.from)) hops.unshift(h);
    return hops;
  };
  for (const id of start) if (goal.has(id)) return [];
  for (let frontier = start; frontier.length;) {
    const following: string[] = [];
    for (const id of frontier) for (const h of down.get(id)!) {
      if (via.has(h.to) || avoid.has(h.to)) continue;
      via.set(h.to, h);
      if (goal.has(h.to)) return done(h.to);
      following.push(h.to);
    }
    frontier = following;
  }
  return null;
}

/** Nodes on some path from `from` to `to`: the slice of the system a flow between them can touch. */
export function between(doc: Doc, from: string[], to: string[], opts: QueryOptions = {}): string[] {
  const a = resolve(doc, from), b = resolve(doc, to);
  const down = depends(doc, a, { avoid: opts.avoid }), up = impact(doc, b, { avoid: opts.avoid });
  for (const id of a) down.set(id, 0);
  for (const id of b) up.set(id, 0);
  return [...down.keys()].filter(id => up.has(id)).sort();
}

/** Groups of nodes that depend on each other in a loop (strongly connected components), largest first. */
export function cycles(doc: Doc): string[][] {
  const { down } = graph(doc);
  const index = new Map<string, number>(), low = new Map<string, number>(), stack: string[] = [], on = new Set<string>();
  const found: string[][] = [];
  let counter = 0;
  for (const root of down.keys()) {
    if (index.has(root)) continue;
    // iterative Tarjan, so large diagrams cannot overflow the call stack
    const work: [string, number][] = [[root, 0]];
    while (work.length) {
      const top = work[work.length - 1];
      const [v, i] = top;
      if (i === 0) { index.set(v, counter); low.set(v, counter++); stack.push(v); on.add(v); }
      const edges = down.get(v)!;
      if (i < edges.length) {
        top[1]++;
        const w = edges[i].to;
        if (!index.has(w)) work.push([w, 0]);
        else if (on.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!));
        continue;
      }
      work.pop();
      if (work.length) { const u = work[work.length - 1][0]; low.set(u, Math.min(low.get(u)!, low.get(v)!)); }
      if (low.get(v) === index.get(v)) {
        const scc: string[] = [];
        let w: string;
        do { w = stack.pop()!; on.delete(w); scc.push(w); } while (w !== v);
        if (scc.length > 1 || edges.some(h => h.to === v)) found.push(scc.sort());
      }
    }
  }
  return found.sort((a, b) => b.length - a.length || (a[0] < b[0] ? -1 : 1));
}

export type QueryOp = 'impact' | 'depends' | 'path' | 'between' | 'cycles';
export interface Query extends QueryOptions { op: QueryOp; nodes?: string[]; from?: string[]; to?: string[] }

const byHop = (hops: Map<string, number>) => {
  const rows = new Map<number, string[]>();
  for (const [id, d] of hops) rows.set(d, [...rows.get(d) ?? [], id]);
  return [...rows.keys()].sort((a, b) => a - b).map(d => `${d}: ${rows.get(d)!.sort().join(', ')}`);
};
const list = (xs?: string[]) => (xs ?? []).join(', ');
const suffix = (q: QueryOptions) => (q.avoid?.length ? ` avoiding ${list(q.avoid)}` : '') + (q.depth !== undefined ? ` within ${q.depth} hop${q.depth === 1 ? '' : 's'}` : '');

/** Compact text answer for agents: a one-line summary, then the result grouped by hop count where it applies. */
export function query(doc: Doc, q: Query): string {
  const need = (xs: string[] | undefined, name: string) => { if (!xs?.length) throw Error(`${q.op} needs ${name}`); return xs; };
  if (q.depth !== undefined && !(Number.isInteger(q.depth) && q.depth >= 1)) throw Error('depth must be a whole number of at least 1');
  switch (q.op) {
    case 'impact': case 'depends': {
      const hops = (q.op === 'impact' ? impact : depends)(doc, need(q.nodes, 'nodes'), q);
      const head = `${q.op} ${list(q.nodes)}${suffix(q)}: ${hops.size} node${hops.size === 1 ? '' : 's'}` +
        (hops.size ? `, up to ${Math.max(...hops.values())} hop${Math.max(...hops.values()) === 1 ? '' : 's'} ${q.op === 'impact' ? 'upstream' : 'downstream'}` : '');
      return [head, ...byHop(hops)].join('\n') + '\n';
    }
    case 'path': {
      const p = path(doc, need(q.from, 'from'), need(q.to, 'to'), q);
      const head = `path ${list(q.from)} to ${list(q.to)}${suffix(q)}: `;
      if (!p) return head + 'none\n';
      return [head + `${p.length} hop${p.length === 1 ? '' : 's'}`, ...p.map(h => `${h.from} -> ${h.to}${h.label ? ': ' + h.label : ''}`)].join('\n') + '\n';
    }
    case 'between': {
      const ids = between(doc, need(q.from, 'from'), need(q.to, 'to'), q);
      return `between ${list(q.from)} and ${list(q.to)}${suffix(q)}: ${ids.length} node${ids.length === 1 ? '' : 's'}\n${ids.join(', ')}\n`;
    }
    case 'cycles': {
      const found = cycles(doc);
      return [`cycles: ${found.length || 'none'}`, ...found.map((c, i) => `${i + 1}: ${c.join(', ')}`)].join('\n') + '\n';
    }
  }
  throw Error('op must be impact, depends, path, between or cycles');
}
