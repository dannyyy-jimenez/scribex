import { neighborhood, outline, print, query, versionOf, type Doc } from '@scribex/core';

export function readDiagram(doc: Doc, view = 'outline', around: string[] = [], depth = 1) {
  const version = versionOf(doc);
  if (view === 'full') return { version, source: print(doc) };
  if (view === 'neighborhood') return { version, source: neighborhood(doc, around, depth) };
  return { version, outline: outline(doc) };
}

/** Validate MCP arguments for diagram_query. Ids may be a list or a single comma-separated string. */
export function queryDiagram(doc: Doc, a: Record<string, unknown>): string {
  // A batch is `queries`. A single question is `op`. Sending both drops the top-level question, so it is an error.
  if (a.op !== undefined && a.queries !== undefined) throw Error('pass either op or queries, not both');
  // Several questions in one call: one round trip instead of one per question.
  if (a.queries !== undefined) {
    const qs = a.queries;
    if (!Array.isArray(qs) || !qs.length || qs.length > 20 || !qs.every(q => q && typeof q === 'object' && !Array.isArray(q)))
      throw Error('queries must be a list of 1 to 20 questions, each with its own op');
    return 'version: ' + versionOf(doc) + '\n' + qs.map((q: Record<string, unknown>, i) =>
      `## ${i + 1}. ${describe(q)}\n` + answerOne(doc, q)).join('\n\n') + '\n';
  }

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
  // The schema says number. Number("2") would coerce a string and hide the type error.
  if (a.depth !== undefined && typeof a.depth !== 'number') throw new TypeError('depth must be a number');
  const depth = a.depth as number | undefined;
  return 'version: ' + versionOf(doc) + '\n' + query(doc, {
    op, nodes: ids(a.nodes, 'nodes'), from: ids(a.from, 'from'), to: ids(a.to, 'to'), avoid: ids(a.avoid, 'avoid'), depth,
  });
}

/** One question of a batch; a bad question reports its error and the others are still answered. */
function answerOne(doc: Doc, q: Record<string, unknown>) {
  if ('queries' in q) return 'error: a batched question cannot hold queries';
  try { return queryDiagram(doc, q).replace(/^version: .*\n/, '').trimEnd(); }
  catch (e) { return 'error: ' + (e instanceof Error ? e.message : String(e)); }
}

/** A one-line heading for one question of a batch, e.g. `impact pg` or `path users -> pg avoid auth`. */
function describe(q: Record<string, unknown>) {
  const list = (v: unknown) => Array.isArray(v) ? v.join(',') : typeof v === 'string' ? v : '';
  const op = String(q.op ?? '');
  const body = op === 'path' || op === 'between' ? `${list(q.from)} -> ${list(q.to)}` : op === 'cycles' ? '' : list(q.nodes);
  return [op, body, q.avoid ? 'avoid ' + list(q.avoid) : '', q.depth !== undefined ? 'depth ' + q.depth : ''].filter(Boolean).join(' ');
}

