import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { diffText, parse, patchText, planEpic, planSource, planText, print, PlanError, type Plan } from '@scribex/core';

const example = (f: string) => readFileSync(new URL(`../../../examples/epic/${f}.dgm`, import.meta.url), 'utf8');
const epic = ['promo', 'gift', 'receipt'].map(f => ({ doc: parse(example(f)).doc, ref: f }));

/** a minimal epic diagram */
const task = (key: string, extra = '', e = 'E-1') => ({ doc: parse(`epic: ${e}\ntask: ${key}\ncheck: test ${key}\n${extra}\na: A`).doc, ref: key });
const problems = (fn: () => Plan): string[] => {
  try { fn(); } catch (e) { if (e instanceof PlanError) return e.problems; throw e; }
  throw Error('expected a PlanError');
};

describe('epic plans', () => {
  it('splits the example epic into two waves: two features in parallel, then the one that uses both', () => {
    for (const { doc } of epic) expect(parse(print(doc)).doc).toEqual(doc);
    const p = planEpic(epic);
    expect(p.epic).toBe('CHK-42');
    expect(p.waves).toEqual([['gift', 'promo'], ['receipt']]);
    expect(p.width).toBe(2);
    expect(p.ready).toEqual(['gift', 'promo']);
    const receipt = p.tasks.find(t => t.key === 'receipt')!;
    // code bindings add to owns (new or edited) and reads (existing); the declared test file stays owned
    expect(receipt.owns).toEqual(['test/receipt.test.ts', 'src/receipt.ts']);
    expect(receipt.reads).toEqual(['src/promo.ts', 'src/gift.ts']);
    expect(planEpic(epic, ['promo']).ready).toEqual(['gift']);
    expect(planEpic(epic, ['promo', 'gift']).ready).toEqual(['receipt']);
    expect(planEpic(epic, ['promo', 'gift', 'receipt']).ready).toEqual([]);
    expect(planText(p)).toContain('3 tasks in 2 waves; up to 2 agents at once');
  });

  it('rejects a cycle and names the loop', () => {
    const ps = problems(() => planEpic([task('a', 'needs: c'), task('b', 'needs: a'), task('c', 'needs: b'), task('d')]));
    expect(ps).toHaveLength(1);
    expect(ps[0]).toMatch(/^cycle: (a -> c -> b -> a|b -> a -> c -> b|c -> b -> a -> c) /);
    expect(problems(() => planEpic([task('a', 'needs: b'), task('b', 'needs: a')]))[0]).toMatch(/^cycle: (a -> b -> a|b -> a -> b)/);
    expect(problems(() => planEpic([task('a', 'needs: a')]))).toEqual(['a: needs itself']);
  });

  it('lists every problem at once: unknown needs, duplicate keys, missing keys and checks, mixed epics', () => {
    const ps = problems(() => planEpic([
      task('a', 'needs: ghost'), task('a'), task('b', '', 'E-2'),
      { doc: parse('epic: E-1\ncheck: x\na: A').doc, ref: 'nokey.dgm' },
      { doc: parse('epic: E-1\ntask: c\na: A').doc },
    ]));
    expect(ps).toEqual(expect.arrayContaining([
      "a: needs 'ghost', which is not a task in this epic",
      'a: two diagrams use this task key',
      'diagram (nokey.dgm): no task: key (give it a short name, unique in the epic)',
      'c: no check: (name the test that proves this task works on its own)',
      expect.stringMatching(/^one plan, one epic: found E-1 \(.*\) and E-2 \(b\)$/),
    ]));
  });

  it('rejects two tasks that could change the same file at once, unless one needs the other', () => {
    const shared = (needs = '') => [task('promo', 'owns: src/total.ts, src/promo.ts'), task('gift', `owns: src/total.ts\n${needs}`)];
    expect(problems(() => planEpic(shared()))).toEqual([
      'promo and gift could both change src/total.ts at the same time: give it to one task, or make one need the other']);
    expect(planEpic(shared('needs: promo')).waves).toEqual([['promo'], ['gift']]);
    // a folder covers the files in it, case-insensitively
    expect(problems(() => planEpic([task('a', 'owns: src/'), task('b', 'owns: SRC/b.ts')]))[0]).toMatch(/^a and b could both change src\/ and SRC\/b.ts/);
    // the same path in different repositories is a different file
    expect(planEpic([task('web', 'repo: web\nowns: src/api.ts'), task('api', 'repo: api\nowns: src/api.ts')]).width).toBe(2);
    expect(problems(() => planEpic([task('a', 'owns: ../x.ts'), task('b', 'owns: /etc/x')]))).toEqual([
      "a: owns '../x.ts' is not a relative path inside the repository", "b: owns '/etc/x' is not a relative path inside the repository"]);
  });

  it('catches a dependency the diagrams show but needs: leaves out', () => {
    const receipt = epic[2].doc;
    const loose = { doc: parse(print(receipt).replace('needs: promo, gift\n', 'needs: gift\n')).doc, ref: 'receipt' };
    expect(problems(() => planEpic([epic[0], epic[1], loose]))).toEqual(['receipt uses src/promo.ts, which promo changes: add needs: promo to receipt']);
    // transitive needs count: c reads what a changes and waits for a through b
    expect(planEpic([task('a', 'owns: src/a.ts'), task('b', 'needs: a'),
      { doc: parse('epic: E-1\ntask: c\nneeds: b\ncheck: t\ntype: sequence\nx: X\ny: Y\nx -> y: f [file=src/a.ts, change=existing]').doc }]).waves)
      .toEqual([['a'], ['b'], ['c']]);
  });

  it('checks the done list', () => {
    expect(problems(() => planEpic(epic, ['receipt']))).toEqual([
      'done: receipt cannot be done before promo, which it needs', 'done: receipt cannot be done before gift, which it needs']);
    expect(problems(() => planEpic(epic, ['nope']))).toEqual(["done: 'nope' is not a task in this epic"]);
  });

  it('draws the plan as a Scribex flowchart with one group per wave', () => {
    const src = planSource(planEpic(epic, ['promo']));
    const { doc, diagnostics } = parse(src);
    expect(diagnostics).toEqual([]);
    expect([...doc.groups.values()].map(g => g.label)).toEqual(['Wave 1 · 2 agents in parallel', 'Wave 2 · 1 agent']);
    expect(doc.nodes.get('promo')!.style?.role).toBe('compute');
    expect(doc.nodes.get('gift')!.style?.highlight).toBeDefined();
    expect([...doc.edges.values()].map(e => `${e.from}->${e.to}`).sort()).toEqual(['gift->receipt', 'promo->receipt']);
    // keys that are reserved words still draw as nodes
    const odd = parse(planSource(planEpic([task('end'), task('title', 'needs: end')]))).doc;
    expect([...odd.nodes.keys()].sort()).toEqual(['end', 'title']);
  });
});

describe('planning keys', () => {
  it('stay node ids outside an epic, so existing flowcharts keep working', () => {
    const src = 'check: Check stock\ntask: Pick task\nstart -> check -> task';
    const { doc, diagnostics } = parse(src);
    expect(diagnostics).toEqual([]);
    expect(doc.meta).toEqual({});
    expect(doc.nodes.get('check')!.label).toBe('Check stock');
    expect(print(doc)).not.toContain('"check"');
  });

  it('are settings after epic:, and a node with the same id is quoted so it round-trips', () => {
    const { doc } = parse('epic: E-1\ncheck: pnpm test\n"check": Check stock\nstart -> "check"');
    expect(doc.meta.check).toBe('pnpm test');
    expect(doc.nodes.get('check')!.label).toBe('Check stock');
    const printed = print(doc);
    expect(printed).toContain('"check": Check stock');
    expect(parse(printed).doc).toEqual(doc);
  });

  it('survive a patch that adds or removes the epic', () => {
    const plain = parse('a: A').doc, planned = parse('epic: E-1\ntask: a\nneeds: b\ncheck: t\na: A').doc;
    const on = patchText(plain, diffText(plain, planned));
    expect([on.ok, on.doc.meta]).toEqual([true, planned.meta]);
    const off = patchText(planned, diffText(planned, plain));
    expect([off.ok, off.doc.meta, [...off.doc.nodes.keys()]]).toEqual([true, {}, ['a']]);
    // a patch to an epic diagram reads planning keys as settings
    expect(patchText(planned, 'needs: b, c').doc.meta.needs).toBe('b, c');
  });
});
