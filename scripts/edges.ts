// Edge-shape report: share of straight / 1-bend / 2-bend / more edges, plus quality, over examples + synthetic graphs.
import { readFileSync, readdirSync } from 'node:fs';
import { parse } from '@scribex/core';
import { layout, quality, membershipOf } from '@scribex/layout';
import { corpus } from '../packages/bench/src/corpus.ts';
import { dgm, elkDefault, elkTuned } from '../packages/bench/src/engines.ts';
const engine = { dgm, elk: elkDefault, 'elk-tuned': elkTuned }[process.argv[2] ?? 'dgm']!;

const rows: string[] = [];
let tot = [0, 0, 0, 0], totE = 0;
const cases: [string, any][] = readdirSync('examples').filter(f => f.endsWith('.dgm')).map(f => [f.replace('.dgm', ''), parse(readFileSync('examples/' + f, 'utf8')).doc]);
for (const c of corpus()) if (!cases.find(k => k[0] === c.name) && c.doc.nodes.size <= 250) cases.push([c.name, c.doc]);
for (const [name, doc] of cases) {
  const s = await engine.run(doc);
  const q = quality(s, membershipOf(doc));
  const b = [0, 0, 0, 0];
  for (const e of s.edges) b[Math.min(3, e.points.length / 2 - 2)]++;
  b.forEach((v, i) => (tot[i] += v)); totE += s.edges.length;
  const pct = (v: number) => ((100 * v) / Math.max(1, s.edges.length)).toFixed(0).padStart(3) + '%';
  rows.push(`${name.padEnd(14)} E=${String(s.edges.length).padStart(4)}  straight ${pct(b[0])}  L ${pct(b[1])}  Z ${pct(b[2])}  3+ ${pct(b[3])}  bends/edge ${(q.bends / Math.max(1, s.edges.length)).toFixed(2)}  cross ${q.crossings}  defects ${q.nodeOverlaps + q.edgeThroughNode + q.labelOverlaps + (q.groupViolations ?? 0)}  score ${q.score}`);
}
console.log(rows.join('\n'));
console.log(`TOTAL straight ${(100 * tot[0] / totE).toFixed(1)}%  L ${(100 * tot[1] / totE).toFixed(1)}%  Z ${(100 * tot[2] / totE).toFixed(1)}%  3+ ${(100 * tot[3] / totE).toFixed(1)}%`);
