import { META_KEYS, quote, type Doc } from '@scribex/core';
import { DiagramError } from './diagnose.ts';
import { textWidth } from './measure.ts';
import { membershipOf, quality, type Quality } from './quality.ts';
import type { Scene } from './types.ts';

/** A hint layout that hits the shared deadline is skipped. It must not fail a request whose drawing is already stored. */
function tryLayout(relayout: (doc: Doc) => Scene, doc: Doc): Scene | undefined {
  try { return relayout(doc); }
  catch (e) {
    if (e instanceof DiagramError && /time budget/.test(e.message)) return undefined;
    throw e;
  }
}

/** Defects the score line folds into one overlaps total, named so lint can say which. */
export function layoutNotes(q: Pick<Quality, 'edgeThroughNode'>): string[] {
  const n = q.edgeThroughNode;
  if (!n) return [];
  return [`${n} ${n === 1 ? 'edge passes' : 'edges pass'} through a node`];
}

const FLOW = ['flowchart', 'flow', 'state'];
/** title wrap width in layoutFlowchart; a word wider than this cannot wrap */
const WRAP = 176;
const META = new Set<string>(META_KEYS);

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
  const alt = tryLayout(relayout, { ...doc, meta: { ...doc.meta, direction: other } });
  if (!alt) return;
  const b = quality(alt, members);
  const clean = !b.nodeOverlaps && !b.labelOverlaps && !b.edgeThroughNode && !b.groupViolations;
  if (!clean || b.crossings > a.crossings || b.score < a.score + 3) return;
  return `direction: ${other} scores ${b.score} instead of ${a.score} (${b.crossings} crossings instead of ${a.crossings}, ${alt.width}x${alt.height} instead of ${scene.width}x${scene.height}).`;
}

/** The first three patch lines, then a comment for the rest, so the block is valid patch syntax. */
export function capPatch(lines: string[]): string {
  const shown = lines.slice(0, 3);
  const more = lines.length - shown.length;
  return shown.join('\n') + (more > 0 ? `\n# and ${more} more` : '');
}

function withLabel(doc: Doc, id: string, label: string): Doc {
  const nodes = new Map(doc.nodes);
  const node = nodes.get(id);
  if (!node) return doc;
  nodes.set(id, { ...node, label });
  return { ...doc, nodes };
}

/** Split the widest unbreakable word with ` | ` so the title can wrap. */
function splitWide(label: string): string | undefined {
  const words = label.split(/\s+/).filter(Boolean);
  const big = words.reduce((a, w) => textWidth(w, 14, true) > textWidth(a, 14, true) ? w : a, '');
  if (!big || big.length < 8 || textWidth(big, 14, true) <= WRAP) return;
  const mid = Math.ceil(big.length / 2);
  const next = label.replace(big, `${big.slice(0, mid)} | ${big.slice(mid)}`);
  return next === label ? undefined : next;
}

/**
 * When the drawing is very wide or tall, a patch that improves it: the other direction when that aspect is better,
 * otherwise a label split that lets an over-wide word wrap. Costs one or two layouts. Undefined at aspect 4 or under.
 */
export function aspectFix(doc: Doc, scene: Scene, relayout: (doc: Doc) => Scene): string | undefined {
  if (doc.meta.type === 'chart') return; // a chart's shape follows its data, not a direction
  const members = membershipOf(doc);
  const q = quality(scene, members);
  if (q.aspect <= 4) return;
  const wide = scene.width > scene.height;
  const flow = !doc.meta.type || FLOW.includes(doc.meta.type);
  let patch: string | undefined;
  if (flow) {
    const flip = scene.direction === 'right' || scene.direction === 'left' ? 'down' : 'right';
    const alt = tryLayout(relayout, { ...doc, meta: { ...doc.meta, direction: flip } });
    if (!alt) return `aspect ${q.aspect}: very ${wide ? 'wide' : 'tall'}.`;
    const aq = quality(alt, members);
    // directionHint already judges wide flowcharts of 8+ nodes and other flowcharts of 20+.
    // There, a direction patch has to clear the same bar (cleaner score, no extra crossings), so a pipeline it leaves alone is not given a contradictory patch.
    const down = scene.direction === 'down' || scene.direction === 'up';
    const ratio = Math.max(q.aspect, scene.width / Math.max(1, scene.height));
    const judged = doc.nodes.size >= (!down && ratio >= 4 ? 8 : 20);
    const scoreOk = aq.crossings <= q.crossings && aq.score >= q.score + 3;
    const clean = !aq.nodeOverlaps && !aq.labelOverlaps && !aq.edgeThroughNode && !aq.groupViolations;
    if (clean && aq.aspect < q.aspect - 0.2 && (scoreOk || !judged)) patch = `direction: ${flip}`;
  }
  if (!patch) {
    const lines: string[] = [];
    let next = doc;
    for (const n of doc.nodes.values()) {
      if (META.has(n.id) || /[\[\]#{}]|\n/.test(n.label)) continue;
      const label = splitWide(n.label);
      if (!label) continue;
      lines.push(`~ ${n.id}: ${quote(label)}`);
      next = withLabel(next, n.id, label);
    }
    if (lines.length) {
      const alt = tryLayout(relayout, next);
      if (alt) {
        const aq = quality(alt, membershipOf(next));
        if (aq.aspect < q.aspect - 0.2) patch = capPatch(lines);
      }
    }
  }
  const issue = `aspect ${q.aspect}: very ${wide ? 'wide' : 'tall'}.`;
  return patch ? `${issue}\n${patch}` : issue;
}
