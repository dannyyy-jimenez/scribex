import type { Doc } from '@scribex/core';
import { membershipOf, quality } from './quality.ts';
import type { Scene } from './types.ts';

const FLOW = ['flowchart', 'flow', 'state'];

/**
 * For a large flowchart, lay it out along the other axis and say so when that is clearly better: a higher score
 * with no more crossings. Costs one extra layout, so it is for lint and agents, never part of `layout`.
 * `relayout` is the caller's layout function, which keeps this file free of any bundle weight.
 */
export function directionHint(doc: Doc, scene: Scene, relayout: (doc: Doc) => Scene, minNodes = 20): string | undefined {
  if (doc.nodes.size < minNodes || (doc.meta.type && !FLOW.includes(doc.meta.type))) return;
  const down = scene.direction === 'down' || scene.direction === 'up';
  const other = down ? 'right' : 'down';
  const members = membershipOf(doc);
  const a = quality(scene, members);
  const alt = relayout({ ...doc, meta: { ...doc.meta, direction: other } });
  const b = quality(alt, members);
  const clean = !b.nodeOverlaps && !b.labelOverlaps && !b.edgeThroughNode && !b.groupViolations;
  if (!clean || b.crossings > a.crossings || b.score < a.score + 3) return;
  return `direction: ${other} scores ${b.score} instead of ${a.score} (${b.crossings} crossings instead of ${a.crossings}, ${alt.width}x${alt.height} instead of ${scene.width}x${scene.height}).`;
}
