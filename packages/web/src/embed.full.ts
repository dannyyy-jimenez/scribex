// scribex-web.full.js: <scribex-diagram> that can also lay out inline source in the page (parser + layout included).
import { parseDoc } from '@scribex/core';
import { chart, heatGraph, layoutSequence, layoutWith, type LayoutOptions } from '@scribex/layout';
import type { Doc } from '@scribex/core';
import { define, setLayout } from './element.ts';
// Every diagram kind.
const KINDS = { sequence: layoutSequence, chart, heatGraph };
const layout = (doc: Doc, opts?: LayoutOptions) => layoutWith(KINDS, doc, opts);
setLayout((source, before) => layout(parseDoc(source).doc, before ? { compare: parseDoc(before).doc } : {}));
define();
export { ScribexDiagram, define } from './element.ts';
export { mount, hit } from './index.ts';
export { parseDoc, layout };
