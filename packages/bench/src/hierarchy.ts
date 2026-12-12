import { hierarchy, pack, partition, treemap, treemapBinary } from 'd3-hierarchy';
import { parse } from '@scribex/core';
import { layout, quality } from '@scribex/layout';
import { renderSvg } from '@scribex/render-svg';

interface Data { name: string; value?: number; children?: Data[] }

function median(run: () => unknown) {
  for (let i = 0; i < 5; i++) run();
  const times = Array.from({ length: 25 }, () => {
    const start = performance.now();
    run();
    return performance.now() - start;
  });
  return times.sort((a, b) => a - b)[12].toFixed(3);
}

console.log(`# Hierarchy benchmark

Node ${process.version}, d3-hierarchy 3.1.3. Median milliseconds over 25 runs after five warm-ups. Same ten groups, labels and weights for both engines. Both build their tree from in-memory data. dgm returns scene geometry, measured label decisions and titles. D3 returns geometry alone. The last timing includes parsing and SVG only for dgm. Differences under a millisecond can be noisy.

| View | Leaves | dgm layout | D3 layout | dgm source to SVG | Visible leaf names | SVG KiB |
|---|---:|---:|---:|---:|---:|---:|`);
for (const n of [50, 250, 1000]) {
  const groups: Data[] = Array.from({ length: 10 }, (_, g) => ({
    name: 'G' + g, children: Array.from({ length: n / 10 }, (_, j) => {
      const id = j * 10 + g;
      return { name: 'N' + id, value: 1 + (id * 37) % 97 };
    }),
  }));
  const body = groups.map(g => `group ${g.name}: ${g.name} {\n` +
    g.children!.map(d => `${d.name}: ${d.name} [value=${d.value}]`).join('\n') + '\n}').join('\n');
  const data: Data = { name: 'root', children: groups };
  for (const kind of ['pack', 'treemap', 'sunburst']) {
    const source = 'type: ' + kind + '\n' + body;
    const { doc, diagnostics } = parse(source);
    if (diagnostics.length || doc.nodes.size !== n) throw Error('Bad fixture');
    const runD3 = kind === 'pack' ? pack<Data>().size([640, 640]).padding(2) :
      kind === 'treemap' ? treemap<Data>().tile(treemapBinary).size([800, 480]).paddingTop(d => d.depth ? 26 : 0) :
      partition<Data>().size([2 * Math.PI, 384]);
    const d3 = () => runD3(hierarchy(data).sum(d => d.value ?? 0).sort((a, b) => b.value! - a.value!));
    const scene = layout(doc), svg = renderSvg(scene);
    const leaves = scene.nodes.filter(d => d.mark && !d.mark.branch);
    if (leaves.length !== d3().leaves().length || quality(scene).nodeOverlaps || svg !== renderSvg(layout(doc)) ||
      /NaN|Infinity/.test(svg)) throw Error('Invalid ' + kind);
    const draw = () => renderSvg(layout(parse(source).doc));
    console.log(`| ${kind} | ${n} | ${median(() => layout(doc))} | ${median(d3)} | ${median(draw)} | ${leaves.filter(d => d.lines.length).length}/${n} | ${(Buffer.byteLength(svg) / 1024).toFixed(1)} |`);
  }
}
console.log(`
The pack uses a bounded frontier and reserves room for captions. D3 uses its own circle packing algorithm. Treemaps use binary subdivision with group headers. Sunburst uses the angular partition and leaves a central hole. Geometry and padding policies differ. The visibility column counts names that fit without hover. Suppressed names remain in SVG titles. This is a fixed-canvas stress test, not a measure of human understanding.`);
