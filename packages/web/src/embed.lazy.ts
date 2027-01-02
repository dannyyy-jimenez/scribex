// scribex-web.lazy.js: like scribex-web.full.js, but split. The entry holds the element, the parser and the flowchart
// layout; sequence and chart layouts are separate files loaded the first time a diagram of that kind appears.
// Serve the whole dist/ folder: the entry imports its chunks relative to its own URL.
import { parseDoc } from '@scribex/core';
// Subpath imports: the package index re-exports every kind, which would pull them all into the entry.
import { layoutWith, type Kinds } from '@scribex/layout/flowchart';
import { define, setLayout } from './element.ts';

const CHARTS = new Set(['chart', 'heatmap', 'bubbles', 'pack', 'treemap', 'sunburst', 'force', 'sankey', 'density', 'voronoi', 'heatgraph']);

async function kindsFor(type: string | undefined): Promise<Kinds> {
  if (type === 'sequence') return { sequence: (await import('./lazy/sequence.ts')).layoutSequence };
  if (type && CHARTS.has(type)) {
    const m = await import('./lazy/charts.ts');
    return { chart: m.chart, heatGraph: m.heatGraph };
  }
  return {};
}

setLayout(async (source, before) => {
  const parsed = parseDoc(source);
  const errors = parsed.diagnostics.filter(d => d.severity === 'error');
  if (errors.length) throw new Error(errors.map(d => `line ${d.line}: ${d.message}`).join('\n'));
  const doc = parsed.doc;
  const prior = before ? parseDoc(before) : undefined;
  return layoutWith(await kindsFor(doc.meta.type), doc, prior && !prior.diagnostics.some(d => d.severity === 'error') ? { compare: prior.doc } : {});
});
define();
export { ScribexDiagram, define } from './element.ts';
export { mount, hit } from './index.ts';
