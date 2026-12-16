import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { parse } from '@scribex/core';
import { layout, membershipOf, quality, textWidth, withBudget } from '@scribex/layout';
import { renderSvg } from '@scribex/render-svg';

const L01 = `title: Checkout scenarios
direction: right
group legend: Legend {
  k1: New [compute]
  k2: Modified [infra]
  k3: Error [error]
}
group happy: Happy path {
  a1: Open cart
  a2: Pay [infra]
  a3: Confirm [compute]
  a1 -> a2
  a2 -> a3
}
group sad: Card declined {
  b1: Open cart
  b2: Pay [infra]
  b3: Declined [error]
  b1 -> b2
  b2 -> b3
}
`;

function legendKeys(n: number, label: (i: number) => string) {
  let s = 'direction: right\ngroup legend: Legend {\n';
  for (let i = 0; i < n; i++) s += `  k${i}: ${label(i)} [compute]\n`;
  s += '}\n';
  for (let g = 0; g < 2; g++) {
    s += `group g${g}: Lane ${g} {\n  a${g}: A\n  b${g}: B\n  a${g} -> b${g}\n}\n`;
  }
  return s;
}

const LONG = 'Customer self-service refund request lane for orders placed through the partner marketplace';

function chain(n: number, dir: string) {
  const lines = [`direction: ${dir}`];
  for (let i = 0; i < n; i++) {
    lines.push(`n${i}: Node ${i}`);
    if (i) lines.push(`n${i - 1} -> n${i}`);
  }
  return parse(lines.join('\n')).doc;
}

function complete(n: number) {
  const lines = ['type: force'];
  for (let i = 0; i < n; i++) lines.push(`n${i}: Node ${i}`);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) lines.push(`n${i} -- n${j}`);
  return parse(lines.join('\n')).doc;
}

describe('pass 6', () => {
  it('keeps swimlanes and the legend strip when laying out again from the previous scene (B-64)', () => {
    for (const src of [L01, L01.replace('direction: right', 'direction: down')]) {
      const doc = parse(src).doc;
      const first = layout(doc);
      const again = layout(doc, { prev: first });
      expect(first.lanes).toBe(true);
      expect(again.lanes).toBe(true);
      expect(again.groups.find(g => g.id === 'legend')?.style?.legend).toBe('true');
      expect(again.width).toBe(first.width);
      expect(again.height).toBe(first.height);
      const lane = (s: typeof first, id: string) => s.groups.find(g => g.id === id)!;
      // the two scenarios still share a start and a length
      if (first.direction === 'right') {
        expect(lane(again, 'happy').x).toBe(lane(again, 'sad').x);
        expect(lane(again, 'happy').w).toBe(lane(again, 'sad').w);
        expect(lane(again, 'legend').y + lane(again, 'legend').h).toBeLessThan(lane(again, 'happy').y);
      } else {
        expect(lane(again, 'happy').y).toBe(lane(again, 'sad').y);
        expect(lane(again, 'happy').h).toBe(lane(again, 'sad').h);
      }
    }
  });

  it('stops port assignment near the budget on a 4000-node chain (B-65)', () => {
    const doc = chain(4000, 'right');
    const tight = performance.now();
    let threw = false;
    try { layout(doc, { direction: 'right', budgetMs: 100 }); }
    catch (e) { threw = /time budget/.test((e as Error).message); if (!threw) throw e; }
    const tightMs = performance.now() - tight;
    // A budget of 100 used to be ignored through port assignment: this machine then finished
    // the whole chain, and a slow machine threw only after the phase, about 15s later.
    if (threw) expect(tightMs).toBeLessThan(400);
    else expect(tightMs).toBeLessThan(100);

    const loose = performance.now();
    threw = false;
    try { layout(doc, { direction: 'right', budgetMs: 1500 }); }
    catch (e) { threw = /time budget/.test((e as Error).message); if (!threw) throw e; }
    const looseMs = performance.now() - loose;
    expect(looseMs).toBeLessThan(threw ? 2500 : 1500);

    // The hint layout shares the outer deadline, so it cannot add another full pass.
    const shared = performance.now();
    expect(() => withBudget(50, () => layout(doc, { direction: 'right' }))).toThrow(/time budget/);
    expect(performance.now() - shared).toBeLessThan(400);
  });

  it('wraps legend chips to the lane width and never turns a legend into a lane (B-66)', () => {
    const many = layout(parse(legendKeys(13, i => `Key ${i}`)).doc);
    const legend = many.groups.find(g => g.id === 'legend')!;
    expect(legend.style?.legend).toBe('true');
    const keys = many.nodes.filter(n => n.id.startsWith('k'));
    expect(keys.every(n => n.h <= 24)).toBe(true);
    expect(new Set(keys.map(n => n.y)).size).toBeGreaterThan(1);
    for (const id of ['g0', 'g1']) expect(many.groups.find(g => g.id === id)!.w).toBeLessThan(500);
    expect(many.width).toBeLessThan(600);
    expect(legend.y + legend.h).toBeLessThan(Math.min(...['g0', 'g1'].map(id => many.groups.find(g => g.id === id)!.y)));

    let long = 'direction: right\ngroup legend: Legend {\n';
    for (let i = 0; i < 12; i++) long += `  k${i}: Key number ${i} with a fairly long description text [compute]\n`;
    long += '}\n';
    for (let g = 0; g < 3; g++) {
      long += `group g${g}: Lane ${g} {\n`;
      for (let i = 0; i < 4; i++) long += `  n${g}_${i}: Step ${i}\n`;
      long += `  n${g}_0 -> n${g}_1\n  n${g}_1 -> n${g}_2\n  n${g}_2 -> n${g}_3\n}\n`;
    }
    const scene = layout(parse(long).doc);
    const strip = scene.groups.find(g => g.id === 'legend')!;
    expect(strip.style?.legend).toBe('true');
    const lanes = [0, 1, 2].map(i => scene.groups.find(g => g.id === `g${i}`)!);
    expect(strip.y + strip.h).toBeLessThan(Math.min(...lanes.map(g => g.y)));
    expect(scene.width).toBeLessThan(1000);
    const q = quality(scene, membershipOf(parse(long).doc));
    expect([q.nodeOverlaps, q.edgeThroughNode]).toEqual([0, 0]);
  });

  it('matches a legend on its title, not on a group id of key or legend (B-67)', () => {
    const src = `title: Secrets platform
direction: right
group key: Key vault {
  hsm: Hardware security module [storage]
  kms: Key management service [compute]
  rot: Rotation schedule
}
group app: Application {
  api: API [api]
  db: Database [storage]
  api -> db
}
`;
    const scene = layout(parse(src).doc);
    expect(scene.groups.find(g => g.id === 'key')?.style?.legend).toBeUndefined();
    for (const id of ['hsm', 'kms', 'rot']) expect(scene.nodes.find(n => n.id === id)!.h).toBeGreaterThanOrEqual(44);
    expect(scene.nodes.find(n => n.id === 'hsm')!.style?.key).toBeUndefined();

    const titled = layout(parse(src.replace('group key: Key vault', 'group vault: Legend')).doc);
    expect(titled.groups.find(g => g.id === 'vault')?.style?.legend).toBe('true');
    expect(titled.nodes.find(n => n.id === 'hsm')!.h).toBeLessThanOrEqual(24);

    const slice = readFileSync(new URL('./fixtures/slice-flow.dgm', import.meta.url), 'utf8');
    const kept = layout(parse(slice).doc);
    expect(kept.groups.find(g => g.id === 'legend')?.style?.legend).toBe('true');
    expect(kept.nodes.find(n => n.id === 'kn')!.h).toBeLessThanOrEqual(24);
  });

  it('widens a lane for its title, and ellipsizes a title that would hit the next one (B-68)', () => {
    const lanes = `direction: right
group a: "${LONG}" {
  a1: Start
  a2: End
  a1 -> a2
}
group b: Back office {
  b1: Start
  b2: End
  b1 -> b2
}
`;
    const scene = layout(parse(lanes).doc);
    const a = scene.groups.find(g => g.id === 'a')!, b = scene.groups.find(g => g.id === 'b')!;
    const need = 28 + textWidth(LONG, 12, true);
    expect(a.w).toBeGreaterThanOrEqual(need - 1);
    expect(a.x + 14 + textWidth(a.label, 12, true)).toBeLessThanOrEqual(scene.width - 8);
    expect(b.w).toBe(a.w);

    const linked = layout(parse(lanes.replace('b1 -> b2\n', 'b1 -> b2\n  a2 -> b1\n')).doc);
    const left = linked.groups.find(g => g.id === 'a')!, right = linked.groups.find(g => g.id === 'b')!;
    expect(left.tip).toBe(LONG);
    expect(left.label.endsWith('…')).toBe(true);
    expect(left.x + 14 + textWidth(left.label, 12, true)).toBeLessThan(right.x + 14);
    const svg = renderSvg(linked);
    expect(svg).toContain(`<title>${LONG}</title>`);

    const uni = layout(parse(`direction: right
group a: "🚀 Lancement — 発射シーケンス مرحلة الإطلاق with a very very very long lane name that goes on and on and on" {
  a1: "Étape 1 😀"
  a2: "ステップ 2"
  a1 -> a2
}
group b: "👨‍👩‍👧 Family lane" {
  b1: Start
  b2: End
  b1 -> b2
}
`).doc);
    const title = uni.groups.find(g => g.id === 'a')!;
    expect(title.x + title.w).toBeLessThanOrEqual(uni.width - 16);
    expect(title.label).toContain('Lancement');
    expect(title.tip).toBeUndefined();
  });

  it('places a dense force graph of up to 16 nodes on a circle of straight chords (B-69)', () => {
    for (const n of [10, 12]) {
      const doc = complete(n);
      const scene = layout(doc);
      const q = quality(scene, membershipOf(doc));
      expect(q.bends, `K${n}`).toBe(0);
      expect(q.edgeThroughNode, `K${n}`).toBe(0);
      expect(q.nodeOverlaps, `K${n}`).toBe(0);
      expect(q.score, `K${n}`).toBeGreaterThanOrEqual(n === 10 ? 58 : 55);
      expect(scene.edges.every(e => e.points.length === 4)).toBe(true);
      // not a tight cluster of tiny nodes, and not a canvas many screens wide
      expect(Math.min(...scene.nodes.map(node => node.w))).toBeGreaterThanOrEqual(48);
      expect(Math.max(scene.width, scene.height)).toBeLessThan(1400);
    }
  });

  it('lays force graphs out the same way twice, without libm in the coordinates (B-63)', () => {
    const rnd = (n: number, m: number, seed: number) => {
      let s = seed >>> 0;
      const next = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
      const lines = ['type: force'];
      for (let i = 0; i < n; i++) lines.push(`n${i}: N${i}`);
      const seen = new Set<string>();
      for (let i = 0; i < n - 1; i++) { lines.push(`n${i} -- n${i + 1}`); seen.add(`${i},${i + 1}`); }
      while (seen.size < m) {
        const a = Math.floor(next() * n), b = Math.floor(next() * n);
        if (a === b) continue;
        const key = `${Math.min(a, b)},${Math.max(a, b)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        lines.push(`n${Math.min(a, b)} -- n${Math.max(a, b)}`);
      }
      return lines.join('\n');
    };
    for (const src of [rnd(15, 30, 1), rnd(20, 40, 2), rnd(30, 60, 3)]) {
      const doc = parse(src).doc;
      const a = layout(doc), b = layout(doc);
      expect(JSON.stringify(a.nodes)).toBe(JSON.stringify(b.nodes));
      expect(JSON.stringify(a.edges.map(e => e.points))).toBe(JSON.stringify(b.edges.map(e => e.points)));
      expect(a.width).toBe(b.width);
      expect(a.height).toBe(b.height);
    }
  }, 30_000);

  it('pins the cloudflare example on the 0.2 line (B-72)', () => {
    const pkg = JSON.parse(readFileSync(new URL('../../../examples/cloudflare/package.json', import.meta.url), 'utf8'));
    const scribex = JSON.parse(readFileSync(new URL('../../scribex/package.json', import.meta.url), 'utf8'));
    expect(pkg.dependencies.scribex).toBe('^' + scribex.version);
    expect(pkg.dependencies.scribex.startsWith('^0.2.')).toBe(true);
  });
});
