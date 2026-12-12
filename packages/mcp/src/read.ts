import { neighborhood, outline, print, query, versionOf, type Doc } from '@scribex/core';

export function readDiagram(doc: Doc, view = 'outline', around: string[] = [], depth = 1) {
  const version = versionOf(doc);
  if (view === 'full') return { version, source: print(doc) };
  if (view === 'neighborhood') return { version, source: neighborhood(doc, around, depth) };
  return { version, outline: outline(doc) };
}

/** Validate MCP arguments for diagram_query. Ids may be a list or a single comma-separated string. */
export function queryDiagram(doc: Doc, a: Record<string, unknown>) {
  const ids = (v: unknown, name: string) => {
    if (v === undefined) return undefined;
    const xs = typeof v === 'string' ? v.split(',') : v;
    if (!Array.isArray(xs) || xs.length > 1000 || !xs.every(x => typeof x === 'string' && x.length <= 200))
      throw Error(name + ' must be a list of ids');
    return xs.map(x => x.trim()).filter(Boolean);
  };
  const op = a.op;
  if (op !== 'impact' && op !== 'depends' && op !== 'path' && op !== 'between' && op !== 'cycles')
    throw Error('op must be impact, depends, path, between or cycles');
  const depth = a.depth === undefined ? undefined : Number(a.depth);
  return 'version: ' + versionOf(doc) + '\n' + query(doc, {
    op, nodes: ids(a.nodes, 'nodes'), from: ids(a.from, 'from'), to: ids(a.to, 'to'), avoid: ids(a.avoid, 'avoid'), depth,
  });
}
