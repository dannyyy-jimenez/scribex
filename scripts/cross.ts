// Crossing report on synthetic graphs (ordering-level count and final drawn count) with timing.
import { layout, quality } from '@scribex/layout';
import { synthetic } from '../packages/bench/src/corpus.ts';
let tot = 0, totQ = 0;
for (const n of [50, 100, 250, 500, 1000]) {
  for (const seed of [1, 2, 3]) {
    const d = synthetic(n, seed);
    const t = performance.now();
    const s = layout(d, { placement: 'blocks' });
    const ms = performance.now() - t;
    const q = n <= 500 ? quality(s).crossings : NaN;
    tot += s.stats.crossings ?? 0; if (!Number.isNaN(q)) totQ += q;
    if (seed === 1) console.log(`n=${n} seed=${seed} order-cross=${s.stats.crossings} drawn=${q} ${ms.toFixed(0)}ms`);
  }
}
console.log('TOTAL order-cross', tot, 'drawn(≤500)', totQ);
