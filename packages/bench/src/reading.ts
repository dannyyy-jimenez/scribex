import { headingHeight } from '@scribex/render-svg';
import { deepStrictEqual, ok } from 'node:assert';
import { readFileSync } from 'node:fs';
import { parse, diff, diffText, patchText, versionOf, type Doc } from '@scribex/core';
import { layout, membershipOf, quality, displacement, type Scene } from '@scribex/layout';
import { renderSvg } from '@scribex/render-svg';

const studies = [
  { topic: 'checkout', variant: 'recall', route: ['shop', 'api', 'bank', 'queue', 'check', 'ops'] },
  { topic: 'pipeline', variant: 'grouped', route: ['vehicles', 'gateway', 'check', 'aggregate', 'alerts'] },
];

// Ignore presentation and declaration order. Preserve repeated edges.
function facts(doc: Doc) {
  return [
    ...Array.from(doc.nodes.values(), n => JSON.stringify([n.id, n.label, n.shape, n.style?.role])),
    ...Array.from(doc.edges.values(), e => JSON.stringify([e.from, e.to, e.label, e.arrow, e.style?.role])),
  ].sort();
}

function trace(scene: Scene, ids: string[]) {
  let prev = '', turns = 0, distance = 0;
  for (let j = 1; j < ids.length; j++) {
    const e = scene.edges.find(e => e.from === ids[j - 1] && e.to === ids[j]);
    ok(e);
    const p = e.points;
    for (let i = 2; i < p.length; i += 2) {
      const dx = p[i] - p[i - 2], dy = p[i + 1] - p[i - 1];
      if (!dx && !dy) continue;
      const dir = Math.sign(dx) + ',' + Math.sign(dy);
      if (prev && prev !== dir) turns++;
      distance += Math.hypot(dx, dy);
      prev = dir;
    }
  }
  return { turns, distance: Math.round(distance) };
}

console.log(`# Reading benchmark

Run \`pnpm bench:reading\` to compare identical system facts within each pair. Changes to labels, directed relationships, arrow type or semantic roles fail the check. Fit uses a 1280 × 800 CSS pixel viewport without upscaling. Edge labels start at 11 px. Turns include changes of direction across successive links. Distance sums connector lengths, excluding travel inside nodes.

| Topic | Design | Matched records | Layout score | Crossings | Defects | Bends | Route turns | Route px | Fitted edge text | Human recall |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|`);
for (const { topic, variant, route } of studies) {
  let original: string[] | undefined;
  for (const name of ['baseline', variant, 'guided']) {
    const path = new URL(`../../../docs/studies/${topic}/${name === 'guided' ? 'baseline' : name}.dgm`, import.meta.url);
    const { doc, diagnostics } = parse(readFileSync(path, 'utf8'));
    deepStrictEqual(diagnostics, []);
    original ??= facts(doc);
    deepStrictEqual(facts(doc), original);
    const scene = layout(doc, { reading: name === 'guided' }), q = quality(scene, membershipOf(doc));
    const svg = renderSvg(scene);
    for (const n of scene.nodes) for (const line of [...n.lines, ...n.sub ?? []]) ok(svg.includes('>' + line + '</text>'));
    const defects = q.nodeOverlaps + q.labelOverlaps + q.edgeThroughNode + q.groupViolations;
    const fit = Math.min(1, 1280 / scene.width, 800 / (scene.height + headingHeight(scene)));
    const { turns, distance } = trace(scene, route);
    console.log(`| ${topic} | [${name === 'baseline' ? 'Baseline' : name === 'guided' ? 'Default' : 'Grouped'}](${topic}/${name}.png) | ${original.length} | ${q.score} | ${q.crossings} | ${defects} | ${q.bends} | ${turns} | ${distance} | ${(fit * 11).toFixed(1)} px | Unmeasured |`);
  }
}
console.log('\nRoutes use node IDs from the source files.\n');
for (const s of studies) console.log('- ' + s.topic + ' — ' + s.route.join(' → '));
console.log('\nRecords count nodes and edges, not memory test items. Defects count node or edge-label overlaps, edges through nodes, and group violations. This does not check group header occlusion. The existing layout score is geometric. See [research and protocol](evidence.md) for human measures.');

console.log(`
## Version comparisons

Each change replaces one timing detail with text of the same width. The benchmark applies the generated guarded patch and verifies the target version. Motion is mean Euclidean displacement of node centres including the height of the heading.

| Topic | Edit | Ops | Highlighted nodes | Mean motion |
|---|---|---:|---:|---:|`);
for (const [topic, from, to] of [['checkout', '30 seconds', '60 seconds'], ['pipeline', '7 days', '8 days']]) {
  const src = readFileSync(new URL(`../../../docs/studies/${topic}/baseline.dgm`, import.meta.url), 'utf8');
  const a = parse(src).doc, b = parse(src.replace(from, to)).doc;
  const before = layout(a);
  const patched = patchText(a, diffText(a, b));
  ok(patched.ok && patched.version === versionOf(b));
  const after = layout(patched.doc, { prev: before, compare: a });
  const highlights = after.nodes.filter(n => n.style?.highlight);
  const screen = (s: Scene) => ({ ...s, nodes: s.nodes.map(n => ({ ...n, y: n.y + headingHeight(s) })) });
  const movement = displacement(screen(before), screen(after));
  ok(highlights.length === 1 && movement === 0);
  console.log(`| ${topic} | ${from} → ${to} | ${diff(a, b).length} | ${highlights.length} | ${movement} px |`);
}
