import { readFileSync } from 'node:fs';
import { parse } from '@scribex/core';
import { layout, quality } from '@scribex/layout';
import { renderSvg } from '@scribex/render-svg';
import { corpus } from './corpus.ts';

function median(run: () => unknown) {
  run();
  const samples = Array.from({ length: 25 }, () => {
    const start = performance.now();
    run();
    return performance.now() - start;
  });
  return samples.sort((a, b) => a - b)[12].toFixed(2);
}

for (const name of ['heatmap', 'heatgraph', 'bubbles', 'pack', 'treemap', 'sunburst', 'force', 'sankey', 'density', 'voronoi']) {
  const source = readFileSync(new URL(`../../../docs/views/${name}.dgm`, import.meta.url), 'utf8');
  const draw = () => renderSvg(layout(parse(source).doc));
  const svg = draw();
  const q = quality(layout(parse(source).doc));
  if (q.nodeOverlaps || q.labelOverlaps || q.edgeThroughNode || svg !== draw()) throw Error(name);
  console.log(`${name}: ${median(draw)} ms parse through SVG, ${Buffer.byteLength(svg)} bytes`);
}
for (const c of corpus().filter(c => c.kind === 'synthetic' && c.doc.nodes.size >= 250)) {
  const scene = layout(c.doc);
  console.log(`${c.name}: ${median(() => quality(scene))} ms quality check, score ${quality(scene).score}`);
}
