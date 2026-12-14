// scribex-web.full.js: <scribex-diagram> that can also lay out inline source in the page (parser + layout included).
import { parseDoc } from '@scribex/core';
import { chart, heatGraph, layoutSequence, layoutWith, type LayoutOptions } from '@scribex/layout';
import type { Doc } from '@scribex/core';
import { define, setLayout } from './element.ts';
// Every diagram kind.
const KINDS = { sequence: layoutSequence, chart, heatGraph };
const layout = (doc: Doc, opts?: LayoutOptions) => layoutWith(KINDS, doc, opts);
setLayout((source, before) => {
  const parsed = parseDoc(source);
  const errors = parsed.diagnostics.filter(d => d.severity === 'error');
  if (errors.length) throw new Error(errors.map(d => `line ${d.line}: ${d.message}`).join('\n'));
  const prior = before ? parseDoc(before) : undefined;
  return layout(parsed.doc, prior && !prior.diagnostics.some(d => d.severity === 'error') ? { compare: prior.doc } : {});
});
define();
export { ScribexDiagram, define } from './element.ts';
export { mount, hit } from './index.ts';
export { parseDoc, layout };
