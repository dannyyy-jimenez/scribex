// Cold start: fresh Node process, import engine, first layout of a 20-node graph. Median of 7.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const tmp = root + 'out/cold/';
mkdirSync(tmp, { recursive: true });
const alias = {
  '@scribex/core': root + 'packages/core/src/index.ts', '@scribex/layout': root + 'packages/layout/src/index.ts',
  '@scribex/render-svg': root + 'packages/render-svg/src/index.ts',
};
const graph = Array.from({ length: 20 }, (_, i) => [`n${i}`, `n${(i * 3 + 1) % 20}`]);
const nodes = JSON.stringify(Array.from({ length: 20 }, (_, i) => `n${i}`));
const edges = JSON.stringify(graph);
const scripts: Record<string, string> = {
  dgm: `import { parse } from '@scribex/core'; import { layout } from '@scribex/layout'; import { renderSvg } from '@scribex/render-svg';
        export function run() { return renderSvg(layout(parse(${JSON.stringify(graph.map(([a, b]) => `${a} -> ${b}`).join('\n'))}).doc)).length; }`,
  dagre: `import dagre from '@dagrejs/dagre';
        export function run() { const g = new dagre.graphlib.Graph(); g.setGraph({}); g.setDefaultEdgeLabel(() => ({}));
        for (const n of ${nodes}) g.setNode(n, { width: 80, height: 40 }); for (const [a, b] of ${edges}) g.setEdge(a, b); dagre.layout(g); return 1; }`,
  elk: `import ELK from 'elkjs/lib/elk.bundled.js';
        export async function run() { const elk = new ELK(); await elk.layout({ id: 'r', layoutOptions: { 'elk.algorithm': 'layered' },
        children: ${nodes}.map(id => ({ id, width: 80, height: 40 })), edges: ${edges}.map(([a, b], i) => ({ id: 'e' + i, sources: [a], targets: [b] })) }); return 1; }`,
};
const median = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1];
console.log('| engine | bundle | cold import | cold first layout | total |\n|---|---:|---:|---:|---:|');
for (const [name, src] of Object.entries(scripts)) {
  const file = `${tmp}${name}.mjs`;
  const r = await build({ stdin: { contents: src, resolveDir: root + 'packages/bench', loader: 'ts' }, bundle: true, minify: true, format: 'esm', platform: 'neutral', mainFields: ['module', 'main'], alias, write: false, logLevel: 'silent' });
  writeFileSync(file, r.outputFiles[0].contents);
  const runner = `const t0 = performance.now(); const m = await import(${JSON.stringify(file)}); const t1 = performance.now(); await m.run(); const t2 = performance.now(); console.log(JSON.stringify([t1 - t0, t2 - t1]));`;
  const imp: number[] = [], first: number[] = [];
  for (let i = 0; i < 7; i++) {
    const [a, b] = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', runner], { encoding: 'utf8' }));
    imp.push(a); first.push(b);
  }
  const kb = (r.outputFiles[0].contents.length / 1024).toFixed(0) + ' KB';
  console.log(`| ${name} | ${kb} | ${median(imp).toFixed(1)} ms | ${median(first).toFixed(1)} ms | ${(median(imp) + median(first)).toFixed(1)} ms |`);
}
