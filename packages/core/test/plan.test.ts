import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { diffText, parse, patchText, planIntent, planSource, planText, print, PlanError, type Plan } from '@scribex/core';

const example = (f: string) => readFileSync(new URL(`../../../examples/intent/${f}.dgm`, import.meta.url), 'utf8');
const intent = ['promo', 'gift', 'receipt'].map(f => ({ doc: parse(example(f)).doc, ref: f }));
const spec = { doc: parse(example('spec')).doc, ref: 'spec' };
const all = [spec, ...intent];

/** a minimal intent diagram */
const task = (key: string, extra = '', e = 'E-1') => ({ doc: parse(`intent: ${e}\ntask: ${key}\ncheck: test ${key}\n${extra}\na: A`).doc, ref: key });
const problems = (fn: () => Plan): string[] => {
  try { fn(); } catch (e) { if (e instanceof PlanError) return e.problems; throw e; }
  throw Error('expected a PlanError');
};

describe('intent plans', () => {
  it('splits the example intent into two waves: two features in parallel, then the one that uses both', () => {
    for (const { doc } of all) expect(parse(print(doc)).doc).toEqual(doc);
    const p = planIntent(all);
    expect(p.intent).toBe('CHK-42');
    expect(p.waves).toEqual([['gift', 'promo'], ['receipt']]);
    expect(p.width).toBe(2);
    expect(p.ready).toEqual(['gift', 'promo']);
    const receipt = p.tasks.find(t => t.key === 'receipt')!;
    // code bindings add to owns (new or edited) and reads (existing); the declared test file stays owned
    expect(receipt.owns).toEqual(['test/receipt.test.ts', 'src/receipt.ts']);
    expect(receipt.reads).toEqual(['src/promo.ts', 'src/gift.ts']);
    expect(planIntent(all, ['promo']).ready).toEqual(['gift']);
    expect(planIntent(all, ['promo', 'gift']).ready).toEqual(['receipt']);
    expect(planIntent(all, ['promo', 'gift', 'receipt']).ready).toEqual([]);
    expect(planText(p)).toContain('3 tasks in 2 waves; up to 2 agents at once');
  });

  it('checks the split against the spec: every step covered by exactly one task', () => {
    for (const f of ['spec', 'promo', 'gift', 'receipt']) expect(parse(example(f)).diagnostics, f).toEqual([]);
    const p = planIntent([spec, ...intent]);
    expect(p.spec!.steps.map(s => s.id)).toEqual(['S1', 'S2', 'S3', 'S4', 'S5', 'S6']);
    expect(p.spec!.steps[4]).toEqual({ id: 'S5', from: 'Orders', to: 'Receipt', label: 'itemise the order' });
    expect(p.tasks.map(t => [t.key, t.covers])).toEqual([['gift', ['S3', 'S4']], ['promo', ['S1', 'S2']], ['receipt', ['S5', 'S6']]]);
    expect(planText(p)).toContain('spec: Discounts at checkout (diagram spec); 6 steps, each covered by one task');
    const edit = (key: string, from: string, to: string) => intent.map(x => x.ref === key ? { doc: parse(print(x.doc).replace(from, to)).doc, ref: key } : x);
    expect(problems(() => planIntent([spec, ...edit('receipt', 'covers: S5, S6', 'covers: S4, S6')]))).toEqual([
      'S4 (Gift cards → Cart: amount used, balance left) is covered by gift and receipt: give each step to one task',
      'S5 (Orders → Receipt: itemise the order) is covered by no task: add it to one task\'s covers:',
    ]);
    expect(problems(() => planIntent([spec, ...edit('promo', 'covers: S1, S2\n', '')]))).toEqual(expect.arrayContaining([
      'promo covers no step of the spec: add covers: with the steps it delivers']));
    expect(problems(() => planIntent([spec, ...edit('gift', 'covers: S3, S4', 'covers: S3, S4, S9')]))).toEqual(['gift covers S9, which is not a step of the spec']);
    // covers without a spec, and two specs
    expect(problems(() => planIntent(intent))).toContain("promo covers S1, S2, but the plan has no spec: include the intent's spec (its diagram without task:), or remove covers:");
    expect(problems(() => planIntent([task('a', 'covers: S1')]))).toEqual(["a covers S1, but the plan has no spec: include the intent's spec (its diagram without task:), or remove covers:"]);
    expect(problems(() => planIntent([spec, { ...spec, ref: 'spec2' }, ...intent]))).toEqual(['two specs: spec and spec2 (only the spec leaves out task:)']);
    expect(problems(() => planIntent([{ doc: parse('intent: CHK-42\ntype: sequence\na: A\nb: B\na -> b: x').doc }, ...intent.map(x => ({ ...x }))]))[0])
      .toBe('spec: no steps; mark the messages tasks deliver with [step=S1], [step=S2] …');
  });

  it('checks calls across tasks against the design that owns the file', () => {
    const edited = intent.map(x => x.ref === 'receipt' ? { doc: parse(print(x.doc).replace('method=giftLine, vars=gift', 'method=giftLines, vars=gift')).doc, ref: 'receipt' } : x);
    expect(problems(() => planIntent([spec, ...edited]))).toEqual(["receipt calls giftLines in src/gift.ts, but gift's design has no giftLines there (it has redeemGift, giftLine)"]);
  });

  it('rejects a cycle and names the loop', () => {
    const ps = problems(() => planIntent([task('a', 'needs: c'), task('b', 'needs: a'), task('c', 'needs: b'), task('d')]));
    expect(ps).toHaveLength(1);
    expect(ps[0]).toMatch(/^cycle: (a -> c -> b -> a|b -> a -> c -> b|c -> b -> a -> c) /);
    expect(problems(() => planIntent([task('a', 'needs: b'), task('b', 'needs: a')]))[0]).toMatch(/^cycle: (a -> b -> a|b -> a -> b)/);
    expect(problems(() => planIntent([task('a', 'needs: a')]))).toEqual(['a: needs itself']);
  });

  it('lists every problem at once: unknown needs, duplicate keys, missing keys and checks, mixed intents', () => {
    const ps = problems(() => planIntent([
      task('a', 'needs: ghost'), task('a'), task('b', '', 'E-2'),
      { doc: parse('intent: E-1\ncheck: x\na: A').doc, ref: 'nokey.dgm' },
      { doc: parse('intent: E-1\ntask: c\na: A').doc },
    ]));
    expect(ps).toEqual(expect.arrayContaining([
      "a: needs 'ghost', which is not a task in this intent",
      'a: two diagrams use this task key',
      'diagram (nokey.dgm): no task: key (give it a short name, unique in the intent)',
      'c: no check: (name the test that proves this task works on its own)',
      expect.stringMatching(/^one plan, one intent: found E-1 \(.*\) and E-2 \(b\)$/),
    ]));
  });

  it('rejects two tasks that could change the same file at once, unless one needs the other', () => {
    const shared = (needs = '') => [task('promo', 'owns: src/total.ts, src/promo.ts'), task('gift', `owns: src/total.ts\n${needs}`)];
    expect(problems(() => planIntent(shared()))).toEqual([
      'promo and gift could both change src/total.ts at the same time: give it to one task, or make one need the other']);
    expect(planIntent(shared('needs: promo')).waves).toEqual([['promo'], ['gift']]);
    // a folder covers the files in it, case-insensitively
    expect(problems(() => planIntent([task('a', 'owns: src/'), task('b', 'owns: SRC/b.ts')]))[0]).toMatch(/^a and b could both change src\/ and SRC\/b.ts/);
    // the same path in different repositories is a different file
    expect(planIntent([task('web', 'repo: web\nowns: src/api.ts'), task('api', 'repo: api\nowns: src/api.ts')]).width).toBe(2);
    expect(problems(() => planIntent([task('a', 'owns: ../x.ts'), task('b', 'owns: /etc/x')]))).toEqual([
      "a: owns '../x.ts' is not a relative path inside the repository", "b: owns '/etc/x' is not a relative path inside the repository"]);
  });

  it('catches a dependency the diagrams show but needs: leaves out', () => {
    const receipt = intent[2].doc;
    const loose = { doc: parse(print(receipt).replace('needs: promo, gift\n', 'needs: gift\n')).doc, ref: 'receipt' };
    expect(problems(() => planIntent([spec, intent[0], intent[1], loose]))).toEqual(['receipt uses src/promo.ts, which promo changes: add needs: promo to receipt']);
    // transitive needs count: c reads what a changes and waits for a through b
    expect(planIntent([task('a', 'owns: src/a.ts'), task('b', 'needs: a'),
      { doc: parse('intent: E-1\ntask: c\nneeds: b\ncheck: t\ntype: sequence\nx: X\ny: Y\nx -> y: f [file=src/a.ts, change=existing]').doc }]).waves)
      .toEqual([['a'], ['b'], ['c']]);
  });

  it('checks the done list', () => {
    expect(problems(() => planIntent(all, ['receipt']))).toEqual([
      'done: receipt cannot be done before promo, which it needs', 'done: receipt cannot be done before gift, which it needs']);
    expect(problems(() => planIntent(all, ['nope']))).toEqual(["done: 'nope' is not a task in this intent"]);
  });

  it('draws the plan as a Scribex flowchart with one group per wave', () => {
    const src = planSource(planIntent(all, ['promo']));
    const { doc, diagnostics } = parse(src);
    expect(diagnostics).toEqual([]);
    expect([...doc.groups.values()].map(g => g.label)).toEqual(['Wave 1 · 2 agents in parallel', 'Wave 2 · 1 agent']);
    expect(doc.nodes.get('promo')!.style?.role).toBe('compute');
    expect(doc.nodes.get('gift')!.style?.highlight).toBeDefined();
    expect([...doc.edges.values()].map(e => `${e.from}->${e.to}`).sort()).toEqual(['gift->receipt', 'promo->receipt']);
    // keys that are reserved words still draw as nodes
    const odd = parse(planSource(planIntent([task('end'), task('title', 'needs: end')]))).doc;
    expect([...odd.nodes.keys()].sort()).toEqual(['end', 'title']);
  });
});

describe('planning keys', () => {
  it('stay node ids outside an intent, so existing flowcharts keep working', () => {
    const src = 'check: Check stock\ntask: Pick task\nstart -> check -> task';
    const { doc, diagnostics } = parse(src);
    expect(diagnostics).toEqual([]);
    expect(doc.meta).toEqual({});
    expect(doc.nodes.get('check')!.label).toBe('Check stock');
    expect(print(doc)).not.toContain('"check"');
  });

  it('are settings after intent:, and a node with the same id is quoted so it round-trips', () => {
    const { doc } = parse('intent: E-1\ncheck: pnpm test\n"check": Check stock\nstart -> "check"');
    expect(doc.meta.check).toBe('pnpm test');
    expect(doc.nodes.get('check')!.label).toBe('Check stock');
    const printed = print(doc);
    expect(printed).toContain('"check": Check stock');
    expect(parse(printed).doc).toEqual(doc);
  });

  it('survive a patch that adds or removes the intent', () => {
    const plain = parse('a: A').doc, planned = parse('intent: E-1\ntask: a\nneeds: b\ncheck: t\na: A').doc;
    const on = patchText(plain, diffText(plain, planned));
    expect([on.ok, on.doc.meta]).toEqual([true, planned.meta]);
    const off = patchText(planned, diffText(planned, plain));
    expect([off.ok, off.doc.meta, [...off.doc.nodes.keys()]]).toEqual([true, {}, ['a']]);
    // a patch to an intent diagram reads planning keys as settings
    expect(patchText(planned, 'needs: b, c').doc.meta.needs).toBe('b, c');
  });
});

it('never approves a plan whose checks ran out of time', () => {
  // receipt calls giftLines, which gift's design does not define, so a full check refuses this split
  const receipt = example('receipt').replace('giftLine(order.gift)', 'giftLines(order.gift)').replace(/method="?giftLine"?/, 'method=giftLines');
  const items = [spec, intent[0], intent[1], { doc: parse(receipt).doc, ref: 'receipt' }];
  expect(() => planIntent(items)).toThrow(/calls giftLines/);
  // wherever the clock runs out, the plan is still refused: by the check that ran, or because the checks stopped
  for (let k = 1; k < 30; k++) {
    let n = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => (++n > k ? 1e7 : 0));
    let problems: string[] = [];
    try { planIntent(items); } catch (e) { problems = (e as PlanError).problems; } finally { clock.mockRestore(); }
    expect(problems.some(p => /calls giftLines|^planning stopped before every check ran/.test(p))).toBe(true);
    expect(problems.filter(p => /planning stopped/.test(p)).length).toBeLessThanOrEqual(1);
  }
});
