// `layout` with every diagram kind. Import `layoutFlowchart` instead for a smaller flowchart-only bundle.
import type { Doc } from '@scribex/core';
import { chart, heatGraph } from './charts.ts';
import { layoutSequence } from './sequence.ts';
import { layoutWith, type Kinds } from './layered.ts';
import type { LayoutOptions, Scene } from './types.ts';

const ALL: Kinds = { sequence: layoutSequence, chart, heatGraph };

/**
 * Lay out any document: flowcharts, state diagrams, sequence diagrams and metric charts. Two coordinate
 * strategies suit flowcharts: rigid blocks (straight long edges, best on deep graphs) and per-layer QP
 * (balanced, best on small trees). Up to 150 nodes both run and the better quality score wins; above that, blocks.
 */
export function layout(doc: Doc, opts: LayoutOptions = {}): Scene {
  return layoutWith(ALL, doc, opts);
}
