// What `type: chart` accepts. Shared by lint (diagnose) and layout (plot.ts), and kept apart from the geometry so
// that a flowchart-only bundle checks charts without carrying the chart code.
import type { Doc, Node } from '@scribex/core';

export type ChartMark = 'line' | 'step' | 'bar' | 'stat' | 'rule' | 'note';

/** The mark a chart node draws: written as a bare word (`[step]`), else a note, else a series, else a bar. */
export function markOf(n: Node): ChartMark {
  const m = n.style?.mark;
  if (m === 'line' || m === 'step' || m === 'bar' || m === 'stat' || m === 'rule') return m;
  if (n.shape === 'note') return 'note';
  return n.style?.values !== undefined ? 'line' : 'bar';
}

const finite = (v: string | undefined) => v !== undefined && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined;
/** `values=1 2 3`, also with commas, as numbers; undefined when any is not a finite number. */
export function numbers(v: string | undefined): number[] | undefined {
  if (v === undefined) return undefined;
  const parts = v.split(/[\s,]+/).filter(Boolean);
  const out = parts.map(Number);
  return parts.length && out.every(Number.isFinite) ? out : undefined;
}
/** `x: Mon, Tue, Wed` as its categories. */
export const categories = (doc: Doc) => doc.meta.x?.split(',').map(s => s.trim()).filter(Boolean) ?? [];

export interface ChartProblem { id?: string; message: string; hint?: string }

export function chartProblems(doc: Doc): ChartProblem[] {
  const out: ChartProblem[] = [];
  const add = (message: string, id?: string, hint?: string) => out.push({ id, message, hint });
  if (doc.edges.size) add('Charts do not draw edges', [...doc.edges.keys()][0], 'use a flowchart, or heatgraph for weighted nodes');
  if (doc.groups.size) add('Charts have no groups', undefined, 'one chart per file; put each series on its own line');
  const xs = categories(doc);
  const marks = new Map<string, ChartMark>();
  for (const n of doc.nodes.values()) marks.set(n.id, markOf(n));
  const kinds = new Set(marks.values());
  if (kinds.has('stat') && [...kinds].some(k => k !== 'stat'))
    add('A chart holds stat cards or a plot, not both', [...marks].find(([, k]) => k !== 'stat')?.[0], 'split the cards into their own file');
  const series = kinds.has('line') || kinds.has('step');
  if (kinds.has('bar') && series)
    add('A chart draws bars or series, not both', [...marks].find(([, k]) => k === 'bar')?.[0], 'give every series values=…, or every bar one value=…');
  const lines = [...marks].filter(([, k]) => k === 'line' || k === 'step');
  if (lines.length > 8) add(`${lines.length} series; a chart has eight colours`, lines[8][0], 'split it into two charts, or fold the smallest series into one named Other');
  for (const n of doc.nodes.values()) {
    const k = marks.get(n.id)!, s = n.style ?? {};
    if (k === 'line' || k === 'step') {
      const v = numbers(s.values);
      if (!v) add(`${n.id} needs values, as finite numbers`, n.id, 'write [values=3 5 8]');
      else if (xs.length && v.length > xs.length) add(`${n.id} has ${v.length} values; x: names ${xs.length}`, n.id, 'give one value per x category');
    }
    if ((k === 'bar' || k === 'rule' || k === 'stat') && finite(s.value) === undefined) add(`${n.id} needs a finite value`, n.id, 'write [value=42]');
    if (k === 'stat') {
      if (s.was !== undefined && finite(s.was) === undefined) add(`${n.id}: was must be a number`, n.id, 'write [was=40]');
      if (s.of !== undefined && !(finite(s.of)! > 0)) add(`${n.id}: of must be a positive number`, n.id, 'write [of=100]');
      if (s.better !== undefined && s.better !== 'up' && s.better !== 'down') add(`${n.id}: better must be up or down`, n.id);
      if (s.values !== undefined && (numbers(s.values)?.length ?? 0) < 2) add(`${n.id}: a sparkline needs two or more numbers`, n.id, 'write [values=3 5 8]');
    }
    if (k === 'note') {
      if (!series) add(`${n.id}: notes pin to an x category on a line or step chart`, n.id);
      else if (!s.at) add(`${n.id} needs at=<x category>`, n.id, 'write [note, at=Thu]');
      else if (xs.length ? !xs.includes(s.at) : !(Number.isInteger(Number(s.at)) && Number(s.at) >= 1))
        add(`${n.id}: at=${s.at} is not an x category`, n.id, xs.length ? 'use one of: ' + xs.join(', ') : 'write x: first, or at=<1-based index>');
    }
    if (k === 'rule' && kinds.has('stat')) add(`${n.id}: rules draw on a plot`, n.id);
  }
  return out;
}
