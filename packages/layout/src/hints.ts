import type { Doc } from '@scribex/core';
import { membershipOf, quality, type Quality } from './quality.ts';
import type { Scene } from './types.ts';

/** Defects the score line folds into one overlaps total, named so lint can say which. */
export function layoutNotes(q: Pick<Quality, 'edgeThroughNode'>): string[] {
  const n = q.edgeThroughNode;
  if (!n) return [];
  return [`${n} ${n === 1 ? 'edge passes' : 'edges pass'} through a node`];
}

const FLOW = ['flowchart', 'flow', 'state'];

/**
 * For a large flowchart, lay it out along the other axis and say so when that is clearly better: a higher score
 * with no more crossings. Costs one extra layout, so it is for lint and agents, never part of `layout`.
 * `relayout` is the caller's layout function, which keeps this file free of any bundle weight.
 */
export function directionHint(doc: Doc, scene: Scene, relayout: (doc: Doc) => Scene, minNodes = 20): string | undefined {
  if (doc.meta.type && !FLOW.includes(doc.meta.type)) return;
  const down = scene.direction === 'down' || scene.direction === 'up';
  const members = membershipOf(doc);
  const a = quality(scene, members);
  // A horizontal flowchart wider than about 4:1 is hard to read even under the usual 20-node bar.
  // The alternate still has to score clearly better, so a genuine pipeline is left alone.
  const ratio = Math.max(a.aspect, scene.width / Math.max(1, scene.height));
  const wide = !down && ratio >= 4;
  if (doc.nodes.size < (wide ? Math.min(minNodes, 8) : minNodes)) return;
  const other = down ? 'right' : 'down';
  const alt = relayout({ ...doc, meta: { ...doc.meta, direction: other } });
  const b = quality(alt, members);
  const clean = !b.nodeOverlaps && !b.labelOverlaps && !b.edgeThroughNode && !b.groupViolations;
  if (!clean || b.crossings > a.crossings || b.score < a.score + 3) return;
  return `direction: ${other} scores ${b.score} instead of ${a.score} (${b.crossings} crossings instead of ${a.crossings}, ${alt.width}x${alt.height} instead of ${scene.width}x${scene.height}).`;
}
