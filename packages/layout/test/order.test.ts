// Provable invariants of crossing minimisation (docs/research/layout.md), checked on random inputs.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { emptyDoc, apply, type Op } from '@scribex/core';
import { countCrossings, sift } from '../src/order.ts';
import { inspectOrder } from '../src/layered.ts';

/** O(E²) reference: two edges between the same layer pair cross iff their ends are in opposite order. */
function naiveCrossings(layers: number[][], down: number[][], pos: ArrayLike<number>): number {
  let c = 0;
  for (let r = 0; r + 1 < layers.length; r++) {
    const es: [number, number][] = [];
    for (const a of layers[r]) for (const b of down[a]) es.push([pos[a], pos[b]]);
    for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) {
      const [a1, b1] = es[i], [a2, b2] = es[j];
      if ((a1 - a2) * (b1 - b2) < 0) c++;
    }
  }
  return c;
}

/** random layered graph: layer sizes, then edges between adjacent layers (parallel edges allowed) */
const layeredArb = fc.array(fc.integer({ min: 1, max: 9 }), { minLength: 1, maxLength: 6 }).chain(sizes =>
  fc.array(fc.tuple(fc.nat({ max: sizes.length - 1 }), fc.nat(), fc.nat()), { maxLength: 60 }).map(raw => {
    const layers: number[][] = [];
    let id = 0;
    for (const s of sizes) layers.push(Array.from({ length: s }, () => id++));
    const down: number[][] = Array.from({ length: id }, () => []);
    for (const [r, a, b] of raw) if (r + 1 < layers.length) down[layers[r][a % layers[r].length]].push(layers[r + 1][b % layers[r + 1].length]);
    return { layers, down };
  }).chain(g => fc.tuple(...g.layers.map(ly => fc.shuffledSubarray(ly, { minLength: ly.length, maxLength: ly.length }))).map(layers => ({ layers, down: g.down }))));

const graphArb = fc.record({
  n: fc.integer({ min: 1, max: 30 }),
  edges: fc.array(fc.tuple(fc.nat(), fc.nat(), fc.boolean()), { maxLength: 50 }),
  groups: fc.boolean(),
}).map(({ n, edges, groups }) => {
  const ops: Op[] = [];
  if (groups) ops.push({ op: 'put_group', id: 'g1', parent: 'g0' });
  for (let i = 0; i < n; i++) ops.push({ op: 'put_node', id: `n${i}`, label: `Node ${i}`, ...(groups && i % 2 === 0 ? { group: `g${i % 3}` } : {}) });
  for (const [a, b, l] of edges) ops.push({ op: 'put_edge', id: `n${a % n}->n${b % n}`, from: `n${a % n}`, to: `n${b % n}`, ...(l ? { label: 'calls' } : {}) });
  const d = emptyDoc(); apply(d, ops); return d;
});

describe('crossing counter', () => {
  it('equals the naive pairwise count', () => {
    fc.assert(fc.property(layeredArb, ({ layers, down }) => {
      const pos = new Int32Array(down.length);
      for (const ly of layers) ly.forEach((v, i) => (pos[v] = i));
      expect(countCrossings(layers, down, pos)).toBe(naiveCrossings(layers, down, pos));
    }), { numRuns: 500 });
  });
});

describe('sifting', () => {
  const total = (list: number[], c: (a: number, b: number) => number) => { let t = 0; for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) t += c(list[i], list[j]); return t; };
  it('permutes the list and never increases the total cost', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 12 }), fc.array(fc.nat({ max: 3 }), { minLength: 144, maxLength: 144 }), (n, m) => {
      const cost = (a: number, b: number) => m[a * 12 + b];
      const list = Array.from({ length: n }, (_, i) => i);
      const before = total(list, cost);
      const out = sift([...list], cost);
      expect([...out].sort((a, b) => a - b)).toEqual(list);
      expect(total(out, cost)).toBeLessThanOrEqual(before);
    }), { numRuns: 500 });
  });
  it('leaves every item at a locally optimal slot when it converges', () => {
    fc.assert(fc.property(fc.integer({ min: 2, max: 8 }), fc.array(fc.nat({ max: 3 }), { minLength: 64, maxLength: 64 }), (n, m) => {
      const cost = (a: number, b: number) => m[a * 8 + b];
      const out = sift(Array.from({ length: n }, (_, i) => i), cost, undefined, 1000);
      const t = total(out, cost);
      for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) {
        const alt = out.filter((_, j) => j !== i);
        alt.splice(k, 0, out[i]);
        expect(total(alt, cost)).toBeGreaterThanOrEqual(t);
      }
    }), { numRuns: 300 });
  });
});

describe('ordering', () => {
  it('only permutes vertices within their layer, and reports its true crossing count', () => {
    fc.assert(fc.property(graphArb, doc => {
      const { order, graph } = inspectOrder(doc);
      const seen = new Uint8Array(graph.rank.length);
      order.layers.forEach((ly, r) => { for (const v of ly) { expect(graph.rank[v]).toBe(r); expect(seen[v]).toBe(0); seen[v] = 1; } });
      expect(seen.every(x => x === 1)).toBe(true);
      const pos = new Int32Array(graph.rank.length);
      for (const ly of order.layers) ly.forEach((v, i) => (pos[v] = i));
      expect(order.cross).toBe(naiveCrossings(order.layers, graph.down, pos));
    }), { numRuns: 200 });
  });
  it('is deterministic', () => {
    fc.assert(fc.property(graphArb, doc => {
      expect(inspectOrder(doc).order).toEqual(inspectOrder(doc).order);
    }), { numRuns: 100 });
  });
});
