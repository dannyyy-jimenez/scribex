import { layout } from '@scribex/layout';
import { synthetic } from '../packages/bench/src/corpus.ts';
const placement = (process.argv[2] ?? 'blocks') as 'blocks' | 'qp';
for (const n of [50, 250, 1000]) {
  const d = synthetic(n);
  let best = Infinity;
  for (let i = 0; i < 5; i++) { const t = performance.now(); layout(d, { placement }); best = Math.min(best, performance.now() - t); }
  console.log(placement, n, best.toFixed(1) + 'ms');
}
