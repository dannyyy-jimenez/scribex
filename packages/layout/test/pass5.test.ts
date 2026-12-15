import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse, patchText, type Doc } from '@scribex/core';
import { aspectFix, diagnose, directionHint, layout, membershipOf, quality, readingHints, withBudget } from '@scribex/layout';

const DENSE = `type: force
n0: Node 0
n1: Node 1
n2: Node 2
n3: Node 3
n4: Node 4
n5: Node 5
n6: Node 6
n7: Node 7
n8: Node 8
n9: Node 9
n1 -- n2
n1 -- n6
n0 -- n8
n5 -- n6
n2 -- n6
n3 -- n8
n4 -- n7
n2 -- n9
n5 -- n7
n6 -- n7
n1 -- n5
n1 -- n7
n0 -- n6
n0 -- n3
n1 -- n4
n1 -- n9
n7 -- n9
n4 -- n8
n0 -- n7
n7 -- n8
n2 -- n5
n3 -- n9
n4 -- n6
n1 -- n3
n4 -- n5
`;

function complete(n: number): Doc {
  const lines = ['type: force'];
  for (let i = 0; i < n; i++) lines.push(`n${i}: Node ${i}`);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) lines.push(`n${i} -- n${j}`);
  return parse(lines.join('\n')).doc;
}

function loneSurrogate(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const n = s.charCodeAt(i + 1);
      if (!(n >= 0xdc00 && n <= 0xdfff)) return true;
      i++;
    } else if (c >= 0xdc00 && c <= 0xdfff) return true;
  }
  return false;
}

const tenth = (v: number) => Math.round(v * 10) / 10;

describe('pass 5', () => {
  it('lays out a dense force graph inside the budget (B-51)', () => {
    const doc = complete(30);
    const t0 = performance.now();
    const scene = layout(doc);
    expect(performance.now() - t0).toBeLessThan(3_000);
    expect(scene.nodes).toHaveLength(30);
    expect(scene.edges).toHaveLength(435);
    expect(() => layout(parse('type: force\na: A\nb: B\na -- b\n').doc, { budgetMs: 0 })).toThrow(/time budget/);
  });

  it('keeps a straight chord when a detour does not reduce hits (B-52)', () => {
    const scene = layout(parse(DENSE).doc);
    const q = quality(scene, membershipOf(parse(DENSE).doc));
    const overlaps = q.nodeOverlaps + q.labelOverlaps + q.edgeThroughNode + q.groupViolations;
    expect(q.edgeThroughNode).toBeLessThan(30);
    expect(q.bends).toBeLessThan(40);
    expect(overlaps).toBeLessThan(30);
    expect(q.score).toBeGreaterThan(40);
    expect(Math.max(...scene.edges.map(e => e.points.length / 2))).toBeLessThanOrEqual(10);

    const sparse = parse(`type: force
a: a
b: b
c: c
d: d
e: e
f: f
g: g
h: h
i: i
j: j
a -- b
b -- c
c -- d
d -- e
e -- f
f -- g
g -- h
h -- i
i -- j
j -- a
a -- c
b -- d
c -- e
d -- f
e -- g
`).doc;
    const sq = quality(layout(sparse));
    expect(sq.edgeThroughNode).toBe(0);
    expect(sq.score).toBeGreaterThan(70);

    const mono = parse(readFileSync(new URL('./fixtures/monorepo.dgm', import.meta.url), 'utf8')).doc;
    const mq = quality(layout(mono));
    expect(mq.edgeThroughNode).toBe(0);
    expect(mq.score).toBeGreaterThanOrEqual(85);
  });

  it('shares one deadline across layout and hints (B-53)', () => {
    const doc = parse('a: A\nb: B\na -> b\n').doc;
    expect(() => withBudget(0, () => layout(doc))).toThrow(/time budget/);
    const scene = layout(doc);
    let fan = 'direction: down\nroot: Root\nsink: Sink\n';
    for (let i = 0; i < 24; i++) fan += `l${i}: Leaf ${i}\nroot -> l${i}\nl${i} -> sink\n`;
    const wide = parse(fan).doc;
    const wideScene = layout(wide);
    expect(directionHint(wide, wideScene, d => layout(d))).toMatch(/^direction: right/);
    expect(withBudget(0, () => directionHint(wide, wideScene, d => layout(d)))).toBeUndefined();
    expect(() => withBudget(0, () => aspectFix(wide, wideScene, d => layout(d)))).not.toThrow();
    const chain = ['direction: down'];
    for (let i = 0; i < 40; i++) chain.push(`n${i}: N${i}`, ...(i ? [`n${i - 1} -> n${i}`] : []));
    const tall = parse(chain.join('\n')).doc;
    const drawn = layout(tall);
    const hint = withBudget(0, () => {
      expect(directionHint(tall, drawn, d => layout(d), 20)).toBeUndefined();
      return aspectFix(tall, drawn, d => layout(d));
    });
    expect(hint === undefined || !/time budget/.test(hint ?? '')).toBe(true);
    expect(() => layout(parse('type: pack\na: A [value=1]\nb: B [value=2]\n').doc, { budgetMs: 0 })).toThrow(/time budget/);
  });

  it('quotes aspect label splits and round-trips every hint patch (B-54)', () => {
    const src = `type: sequence
a: "Supercalifragilisticexpialidociousextraordinarily // keep this"
b: "Supercalifragilisticexpialidociousextraordinarily %% and this"
c: "Supercalifragilisticexpialidociousextraordinarily -> x"
d: "Supercalifragilisticexpialidociousextraordinarily [api]"
e: "Short | Supercalifragilisticexpialidociousextraordinarily"
a -> b: hi
b -> c: hi
c -> d: hi
d -> e: hi
`;
    const doc = parse(src).doc;
    const scene = layout(doc);
    const hint = aspectFix(doc, scene, d => layout(d)) ?? '';
    expect(hint).toMatch(/~ a: ".*\/\/ keep this"/);
    expect(hint).toMatch(/~ b: ".*%% and this"/);
    const sources = [
      src,
      'a: A\nb: B\nc: C\na -> b -> c\n',
      readFileSync(new URL('./fixtures/returns.dgm', import.meta.url), 'utf8'),
    ];
    for (const source of sources) {
      let next = parse(source).doc;
      const drawn = layout(next);
      const hints = [...readingHints(next, drawn), aspectFix(next, drawn, d => layout(d)) ?? ''];
      for (const block of hints) {
        const patch = block.split('\n').filter(l => /^(~ |direction: )/.test(l)).join('\n');
        if (!patch) continue;
        const applied = patchText(next, patch);
        expect(applied.ok, applied.problems.join('\n') + '\n' + patch).toBe(true);
        expect(applied.problems, patch).toEqual([]);
        const errors = diagnose(applied.doc).filter(d => d.severity === 'error');
        expect(errors).toEqual([]);
        layout(applied.doc);
        next = applied.doc;
      }
    }
    const patch = hint.split('\n').filter(l => l.startsWith('~ ')).join('\n');
    const applied = patchText(doc, patch);
    expect(applied.ok).toBe(true);
    expect(applied.doc.nodes.get('a')?.label).toContain('// keep this');
    expect(applied.doc.nodes.get('b')?.label).toContain('%% and this');
    expect(applied.doc.nodes.get('c')?.label).toContain('-> x');
  });

  it('does not cut a label through an emoji or a ZWJ sequence (B-56)', () => {
    const split = layout(parse('type: pack\na: "😀😀😀😀" [value=1]\nb: B [value=10]\nc: C [value=10]\n').doc);
    const lines = split.nodes.find(n => n.id === 'a')!.lines;
    expect(lines.join('\n')).not.toMatch(/\uFFFD/);
    for (const line of lines) expect(loneSurrogate(line), line).toBe(false);
    expect(lines.join('')).toContain('😀');

    const family = '👨‍👩‍👧‍👦';
    const packed = layout(parse(`type: pack
a: "${'😀'.repeat(40)}" [value=5]
b: B [value=40]
c: "${'🚀'.repeat(16)}" [value=12]
d: "${family.repeat(12)}" [value=8]
`).doc);
    for (const n of packed.nodes) for (const line of [...n.lines, ...(n.sub ?? [])]) {
      expect(loneSurrogate(line), `${n.id} ${line}`).toBe(false);
      if (line.includes('\u200d')) expect(line.includes(family) || line.endsWith('…')).toBe(true);
    }
  });

  it('rounds a pack group total the way a leaf value is shown (B-57)', () => {
    const scene = layout(parse(`type: pack
group g: Cloud spend {
  a: Compute [value=0.1]
  b: Storage [value=0.2]
}
big: Everything else [value=500]
`).doc);
    const footer = scene.nodes.find(n => n.id === 'summary:top')!.lines.join('\n');
    expect(footer).toContain('Cloud spend · 0.3');
    expect(footer).not.toContain('0.30000000000000004');
    expect(scene.nodes.find(n => n.id === 'group:g')!.mark!.title).toBe('Cloud spend · 0.3');
  });

  it('cuts a very long pack label without a quadratic scan (B-61)', () => {
    const label = 'A'.repeat(40_000);
    const t0 = performance.now();
    const scene = layout(parse(`type: pack\na: "${label}" [value=5]\nb: B [value=40]\n`).doc);
    expect(performance.now() - t0).toBeLessThan(500);
    const line = scene.nodes.find(n => n.id === 'a')!.lines[0];
    expect(line.endsWith('…')).toBe(true);
    expect(line.length).toBeLessThan(80);
    expect(line.startsWith('AAAA')).toBe(true);
  });

  it('rounds force coordinates to a tenth of a pixel (B-63)', () => {
    const scene = layout(parse(DENSE).doc);
    for (const n of scene.nodes) {
      expect(n.x).toBe(tenth(n.x));
      expect(n.y).toBe(tenth(n.y));
      expect(n.w).toBe(tenth(n.w));
      expect(n.h).toBe(tenth(n.h));
    }
    for (const e of scene.edges) for (const p of e.points) expect(p).toBe(tenth(p));
  });
});
