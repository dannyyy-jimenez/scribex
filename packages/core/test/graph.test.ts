import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { between, cycles, depends, impact, parse, path, query } from '../src/index.ts';

const doc = (src: string) => {
  const r = parse(src);
  expect(r.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  return r.doc;
};

const shop = doc(`
web: Web app [external]
gw: API Gateway [api]
group pay: Payments {
  payments: Payments service
  ledger: Ledger DB [db]
}
orders: Orders service
orders_db: Orders DB [db]
auth: Auth service
pii: Customer PII [db]
note: Reviewed in March [note]
web -> gw: HTTPS
gw -> orders: routes
gw -> auth: verify
auth -> pii: reads
orders -> payments: charge
orders -> orders_db: writes
payments -> ledger: writes
payments -> orders: callback
note -- orders
`);

describe('graph queries', () => {
  it('impact walks up the arrows and groups results by hop', () => {
    expect(Object.fromEntries(impact(shop, ['ledger']))).toEqual({ payments: 1, orders: 2, gw: 3, web: 4 });
    expect(query(shop, { op: 'impact', nodes: ['ledger'] })).toBe(
      'impact ledger: 4 nodes, up to 4 hops upstream\n1: payments\n2: orders\n3: gw\n4: web\n');
  });
  it('depends walks down, honours depth and avoid, and skips notes', () => {
    expect([...depends(shop, ['gw']).keys()].sort()).toEqual(['auth', 'ledger', 'orders', 'orders_db', 'payments', 'pii']);
    expect([...depends(shop, ['gw'], { depth: 1 }).keys()].sort()).toEqual(['auth', 'orders']);
    expect([...depends(shop, ['gw'], { avoid: ['orders'] }).keys()].sort()).toEqual(['auth', 'pii']);
    expect(impact(shop, ['orders']).has('note')).toBe(false);
  });
  it('groups expand to their members', () => {
    expect([...impact(shop, ['pay']).keys()].sort()).toEqual(['gw', 'orders', 'web']);
  });
  it('path finds a shortest route, or none when every route crosses avoid', () => {
    expect(path(shop, ['web'], ['pii'])!.map(h => h.to)).toEqual(['gw', 'auth', 'pii']);
    expect(path(shop, ['web'], ['pii'], { avoid: ['auth'] })).toBeNull();
    expect(query(shop, { op: 'path', from: ['web'], to: ['pii'], avoid: ['auth'] })).toBe('path web to pii avoiding auth: none\n');
    expect(query(shop, { op: 'path', from: ['web'], to: ['ledger'] })).toBe(
      'path web to ledger: 4 hops\nweb -> gw: HTTPS\ngw -> orders: routes\norders -> payments: charge\npayments -> ledger: writes\n');
  });
  it('between and cycles', () => {
    expect(between(shop, ['gw'], ['ledger'])).toEqual(['gw', 'ledger', 'orders', 'payments']);
    expect(cycles(shop)).toEqual([['orders', 'payments']]);
    expect(query(shop, { op: 'cycles' })).toBe('cycles: 1\n1: orders, payments\n');
  });
  it('rejects unknown ids and bad depth with an actionable message', () => {
    expect(() => impact(shop, ['nope'])).toThrow(/Unknown node or group: nope/);
    expect(() => query(shop, { op: 'impact', nodes: ['gw'], depth: 0 })).toThrow(/depth/);
    expect(() => query(shop, { op: 'path', from: ['gw'] })).toThrow(/path needs to/);
  });
  it('undirected and two-way edges count both ways', () => {
    const d = doc('a: A\nb: B\nc: C\na <-> b\nb -- c');
    expect([...depends(d, ['c']).keys()].sort()).toEqual(['a', 'b']);
    expect(cycles(d)).toEqual([['a', 'b', 'c']]);
  });
});

// Independent oracle: transitive closure by repeated squaring of a boolean matrix.
describe('graph queries agree with a brute-force closure', () => {
  const arb = fc.record({
    n: fc.integer({ min: 1, max: 12 }),
    edges: fc.array(fc.tuple(fc.nat(11), fc.nat(11), fc.constantFrom('->', '<->', '--')), { maxLength: 30 }),
    avoid: fc.array(fc.nat(11), { maxLength: 3 }),
  });
  const build = ({ n, edges }: { n: number; edges: [number, number, string][] }) => {
    const es = edges.filter(([a, b]) => a < n && b < n);
    const src = [...Array.from({ length: n }, (_, i) => `n${i}: N${i}`), ...es.map(([a, b, k], i) => `n${a} ${k} n${b}: e${i}`)].join('\n');
    const m = Array.from({ length: n }, () => Array(n).fill(false));
    for (const [a, b, k] of es) { m[a][b] = true; if (k !== '->') m[b][a] = true; }
    return { d: doc(src), m, n };
  };
  const closure = (m: boolean[][], n: number, blocked: Set<number>) => {
    const r = m.map((row, i) => row.map((x, j) => x && !blocked.has(i) && !blocked.has(j)));
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (r[i][k] && r[k][j]) r[i][j] = true;
    return r;
  };
  it('impact, depends, path and cycles', () => {
    fc.assert(fc.property(arb, input => {
      const { d, m, n } = build(input);
      const avoid = [...new Set(input.avoid.filter(i => i < n))];
      const blocked = new Set(avoid);
      const r = closure(m, n, blocked), free = closure(m, n, new Set());
      for (let x = 0; x < n; x++) {
        const up = [...impact(d, ['n' + x]).keys()].sort();
        expect(up).toEqual(Array.from({ length: n }, (_, i) => i).filter(i => i !== x && free[i][x]).map(i => 'n' + i).sort());
        const down = [...depends(d, ['n' + x]).keys()].sort();
        expect(down).toEqual(Array.from({ length: n }, (_, i) => i).filter(i => i !== x && free[x][i]).map(i => 'n' + i).sort());
        for (let y = 0; y < n; y++) {
          if (x === y || blocked.has(x) || blocked.has(y)) continue;
          const p = path(d, ['n' + x], ['n' + y], { avoid: avoid.map(i => 'n' + i) });
          expect(p !== null).toBe(r[x][y]);
          if (p) {
            expect(p[0].from).toBe('n' + x);
            expect(p.at(-1)!.to).toBe('n' + y);
            for (const h of p) { expect(m[+h.from.slice(1)][+h.to.slice(1)]).toBe(true); expect(blocked.has(+h.to.slice(1))).toBe(false); }
          }
        }
      }
      // every node in a reported cycle reaches every other one, and every mutually reachable pair shares a cycle
      const found = cycles(d);
      const where = new Map(found.flatMap((c, i) => c.map(id => [+id.slice(1), i])));
      for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) {
        const loop = x === y ? free[x][x] : free[x][y] && free[y][x];
        if (x === y) expect(where.has(x)).toBe(loop);
        else expect(where.has(x) && where.get(x) === where.get(y)).toBe(loop);
      }
    }), { numRuns: 300 });
  });
});
