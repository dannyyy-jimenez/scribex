import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { print, parse } from '@scribex/core';
import { quality, type Scene } from '@scribex/layout';
import { renderSvg } from '@scribex/render-svg';
import { corpus } from './corpus.ts';
import { dagreEngine, dgm, elkDefault, elkTuned, type Engine } from './engines.ts';

const engines: Engine[] = [dgm, elkDefault, elkTuned, dagreEngine];
const outDir = fileURLToPath(new URL('../../../docs/', import.meta.url));
mkdirSync(outDir + 'bench', { recursive: true });

async function time(fn: () => unknown, budgetMs: number): Promise<{ median: number; scene: Scene }> {
  let scene = (await fn()) as Scene; // warm-up
  const ts: number[] = [];
  const t0 = performance.now();
  while (ts.length < 3 || (performance.now() - t0 < budgetMs && ts.length < 200)) {
    const s = performance.now();
    scene = (await fn()) as Scene;
    ts.push(performance.now() - s);
  }
  ts.sort((a, b) => a - b);
  return { median: ts[ts.length >> 1], scene };
}

const rows: string[] = [];
const summary = new Map<string, { score: number; ms: number; n: number; wins: number; crossings: number; overlaps: number }>();
const md: string[] = [`# Benchmark\n\nAll engines get identical node and label sizes (dgm's font-metric measurement), so only layout differs. Quality is computed by the same \`quality()\` code on every engine's output. Times are warm medians in Node ${process.version}; dgm includes parsing its own text.\n`];
md.push('| case | nodes | edges | engine | ms | score | crossings | bends | overlaps* | edge len | area | aspect |');
md.push('|---|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|');
// Layout comparison is like for like: sequence diagrams and pinned notes have their own layouts in dgm, which the
// layered engines would treat as plain graphs.
const layered = (c: ReturnType<typeof corpus>[number]) =>
  c.doc.meta.type !== 'sequence' && ![...c.doc.nodes.values()].some(n => n.shape === 'note' && n.style?.pin);
for (const c of corpus().filter(layered)) {
  const text = print(c.doc);
  const flat = c.doc.groups.size > 0; // dagre/elk run without groups here
  let best = -1, bestName = '';
  const results: [string, number, ReturnType<typeof quality>][] = [];
  for (const e of engines) {
    if (e === elkTuned && c.doc.nodes.size > 500) { results.push([e.name, NaN, null as any]); continue; } // 45 s/run: skipped
    const budget = c.doc.nodes.size > 400 ? 3000 : 800;
    try {
      const { median, scene } = e === dgm ? await time(() => dgm.run(parse(text).doc), budget) : await time(() => e.run(c.doc), budget);
      const q = quality(scene);
      results.push([e.name, median, q]);
      if (q.score > best) { best = q.score; bestName = e.name; } else if (q.score === best) bestName = ''; // ties: no winner
      if (c.doc.nodes.size <= 100) writeFileSync(`${outDir}bench/${c.name}.${e.name}.svg`, renderSvg(scene));
    } catch (err) {
      results.push([e.name, NaN, null as any]);
      console.error(e.name, c.name, String(err).slice(0, 200));
    }
  }
  for (const [name, ms, q] of results) {
    if (!q) { md.push(`| ${c.name} | | | ${name} | skipped | | | | | | | |`); continue; }
    const s = summary.get(name) ?? { score: 0, ms: 0, n: 0, wins: 0, crossings: 0, overlaps: 0 };
    s.score += q.score; s.ms += ms; s.n++; s.crossings += q.crossings; s.overlaps += q.nodeOverlaps + q.edgeThroughNode + q.labelOverlaps;
    if (name === bestName) s.wins++;
    summary.set(name, s);
    md.push(`| ${c.name}${flat && name !== 'dgm' ? ' (no groups)' : ''} | ${q.nodes} | ${q.edges} | ${name === bestName ? '**' + name + '**' : name} | ${ms.toFixed(2)} | ${q.score} | ${q.crossings} | ${q.bends} | ${q.nodeOverlaps + q.edgeThroughNode + q.labelOverlaps} | ${q.edgeLength} | ${q.areaRatio} | ${q.aspect} |`);
    rows.push(`${c.name.padEnd(12)} ${name.padEnd(10)} ${ms.toFixed(2).padStart(9)}ms  score ${String(q.score).padStart(5)}  cross ${String(q.crossings).padStart(4)}  bends ${String(q.bends).padStart(5)}  defects ${q.nodeOverlaps + q.edgeThroughNode + q.labelOverlaps}`);
  }
  console.log(rows.splice(0).join('\n'));
}
md.push('\n*overlaps = node overlaps + edges through nodes + label overlaps\n\n## Summary\n\n| engine | mean score | best-score wins | total crossings | total defects | mean ms |\n|---|---:|---:|---:|---:|---:|');
for (const [name, s] of summary) md.push(`| ${name} | ${(s.score / s.n).toFixed(1)} | ${s.wins} | ${s.crossings} | ${s.overlaps} | ${(s.ms / s.n).toFixed(2)} |`);
writeFileSync(outDir + 'bench.md', md.join('\n') + '\n');
console.log('\n' + md.slice(-summary.size - 2).join('\n'));
