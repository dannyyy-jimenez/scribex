import { describe, expect, it } from 'vitest';
import { diffText, outline, parse, patchText, planIntent, planSource, print, versionOf, PlanError } from '@scribex/core';
import { layout } from '@scribex/layout';
import { renderSvg } from '@scribex/render-svg';
import { toMermaid } from '../../cli/src/mermaid.ts';

describe('node becomes a group (B-01)', () => {
  it('keeps the group label and the declaration order', () => {
    const a = parse('g: Gateway | old label [api]\nx: Worker [compute]\nx -> g: call\n').doc;
    const b = parse('group g: Gateway | the group [api] {\n  x: Worker [compute]\n}\n').doc;
    const patched = patchText(a, diffText(a, b));
    expect(patched.ok, patched.problems.join('\n')).toBe(true);
    expect(patched.doc.groups.get('g')?.label).toBe('Gateway | the group');
    expect(print(patched.doc)).toBe(print(b));
    expect(versionOf(patched.doc)).toBe(versionOf(b));
    const left = parse('a: A\nb: B\nc: C\na -> b -> c\n').doc;
    const right = parse('c: C\nb: B\na: A\na -> b -> c\n').doc;
    const ordered = patchText(left, diffText(left, right));
    expect([...ordered.doc.nodes.keys()]).toEqual(['c', 'b', 'a']);
    expect(versionOf(ordered.doc)).toBe(versionOf(right));
  });
});

describe('hash comments (B-22)', () => {
  it('treats #word at the start, after an endpoint, or after attributes as a comment and says so', () => {
    const { doc, diagnostics } = parse('#comment\na -> b #later\nc: C [api] #note\na -> c: fix issue #42\n');
    expect(doc.nodes.has('comment')).toBe(false);
    expect([...doc.nodes.keys()].sort()).toEqual(['a', 'b', 'c']);
    expect(doc.nodes.get('b')!.label).toBe('b');
    expect(doc.nodes.get('c')!.label).toBe('C');
    expect(doc.nodes.get('c')!.style?.role).toBe('api');
    expect(doc.edges.get('a->c')!.label).toBe('fix issue #42');
    const warnings = diagnostics.filter(d => d.severity === 'warning').map(d => d.message).join('\n');
    expect(warnings).toMatch(/#comment/);
    expect(warnings).toMatch(/#later/);
    expect(warnings).toMatch(/#note/);
    expect(diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  });

  it('keeps a quoted label that ends in ]# through a text patch', () => {
    const a = parse('').doc;
    const b = parse('a: a\na -> a: "]#"\n').doc;
    expect(b.edges.get('a->a')!.label).toBe(']#');
    const via = patchText(a, diffText(a, b));
    expect(via.ok, via.problems.join('\n')).toBe(true);
    expect(via.doc.edges.get('a->a')!.label).toBe(']#');
  });
});

describe('anchors and sequence inserts (B-23, B-24, B-25)', () => {
  const base = () => parse('type: sequence\nc: Client\ns: Server\nd: DB\nc -> s: one\ns -> s: loop\n').doc;

  it('errors on an unknown anchor and leaves the message where it is', () => {
    const r = patchText(base(), '~ s -> s: loop [after=typo]');
    expect(r.ok).toBe(false);
    expect(r.problems.join(' ')).toMatch(/typo/);
    expect([...r.doc.edges.keys()]).toEqual(['c->s', 's->s']);
    const added = patchText(base(), '+ c -> d: extra [after=nope]');
    expect(added.ok).toBe(false);
    expect(added.problems.join(' ')).toMatch(/nope/);
  });

  it('adds another self-message instead of relabelling the existing one', () => {
    const r = patchText(base(), '+ s -> s: audit');
    expect(r.doc.edges.get('s->s')!.label).toBe('loop');
    expect(r.doc.edges.get('s->s#2')!.label).toBe('audit');
    expect(r.problems.join(' ')).toMatch(/s -> s#2/);
  });

  it('lands two inserts with the same anchor in source order', () => {
    const r = patchText(base(), '+ d -> d: first [after=c->s]\n+ c -> c: second [after=c->s]\n');
    expect(r.ok, r.problems.join('\n')).toBe(true);
    expect([...r.doc.edges.keys()]).toEqual(['c->s', 'd->d', 'c->c', 's->s']);
  });
});

describe('flowchart edge order (B-31)', () => {
  it('emits an empty patch when only the edge order changed', () => {
    const a = parse('a: A\nb: B\nc: C\na -> b\nb -> c\n').doc;
    const b = parse('a: A\nb: B\nc: C\nb -> c\na -> b\n').doc;
    expect(diffText(a, b).split('\n').filter(l => l && !l.startsWith('@base'))).toEqual([]);
  });
});

describe('meta keys that are node lines (B-33, B-39)', () => {
  it('keeps intent, goal and consumers as nodes when the value is a node line', () => {
    const { doc, diagnostics } = parse('user: User [external]\nintent: Classify intent [compute]\ngoal: Pick goal [db]\nuser -> intent -> goal\n');
    expect(doc.meta.intent).toBeUndefined();
    expect(doc.meta.goal).toBeUndefined();
    expect(doc.nodes.get('intent')!.label).toBe('Classify intent');
    expect(doc.nodes.get('intent')!.style?.role).toBe('compute');
    expect(doc.nodes.get('goal')!.label).toBe('Pick goal');
    expect(doc.nodes.get('goal')!.shape).toBe('cylinder');
    expect(diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    const planned = parse('intent: checkout\ngoal: Hold the stock\nconsumers: user\ntask: ship\ncheck: pnpm test\n');
    expect(planned.doc.meta.intent).toBe('checkout');
    expect(planned.doc.meta.goal).toBe('Hold the stock');
    expect(planned.doc.meta.task).toBe('ship');
  });

  it('says when intent: comes after the task lines', () => {
    const { diagnostics } = parse('task: ship\ncheck: pnpm test\nowns: src/a.ts\nintent: LATE\n');
    expect(diagnostics.some(d => d.severity === 'error' && /must come before/.test(d.message))).toBe(true);
  });
});

describe('plan map ids (B-36)', () => {
  const task = (key: string, extra = '') => ({ doc: parse(`intent: E\ntask: ${key}\ncheck: t\n${extra}a: A\n`).doc, ref: key });

  it('does not collide with a task named wave1 and does not quote ids the parser accepts', () => {
    const src = planSource(planIntent([task('wave1'), task('1a', 'needs: wave1\n'), task('a.b', 'needs: wave1\n'), task('end', 'needs: wave1\n')]));
    const { doc, diagnostics } = parse(src);
    expect(diagnostics, diagnostics.map(d => d.message).join('\n')).toEqual([]);
    expect(doc.groups.has('_wave1')).toBe(true);
    expect(doc.groups.has('wave1')).toBe(false);
    expect(doc.nodes.has('wave1')).toBe(true);
    expect(doc.nodes.has('1a')).toBe(true);
    expect(doc.nodes.has('a.b')).toBe(true);
    expect(doc.nodes.has('end')).toBe(true);
    expect(src).not.toContain('"1a"');
    expect(src).not.toContain('"a.b"');
  });

  it('caps a plan whose tasks all own the same files (B-32)', () => {
    const files = Array.from({ length: 20 }, (_, i) => `src/f${i}.ts`).join(', ');
    const items = Array.from({ length: 30 }, (_, i) => task('t' + i, `owns: ${files}\n`));
    try {
      planIntent(items);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(PlanError);
      const problems = (e as PlanError).problems;
      expect(problems.length).toBeLessThan(50);
      expect(problems.join('\n')).toMatch(/and \d+ more|could both change/);
    }
  });
});

describe('label text keeps arrows and semicolons (B-83)', () => {
  const src = [
    'a: Login → Dashboard',
    'b: "Quoted ← back"',
    'c: Sync ↔ peers',
    'a -> b: next → done',
    'd: ends with semi;',
    'd -> a: SELECT 1;',
  ].join('\n');

  it('keeps unicode arrows and trailing semicolons inside labels', () => {
    const { doc, diagnostics } = parse(src);
    expect(diagnostics).toEqual([]);
    expect(doc.nodes.get('a')!.label).toBe('Login → Dashboard');
    expect(doc.nodes.get('b')!.label).toBe('Quoted ← back');
    expect(doc.nodes.get('c')!.label).toBe('Sync ↔ peers');
    expect(doc.edges.get('a->b')!.label).toBe('next → done');
    expect(doc.nodes.get('d')!.label).toBe('ends with semi;');
    expect(doc.edges.get('d->a')!.label).toBe('SELECT 1;');
    const fmt = print(doc);
    expect(fmt).toContain('a: Login → Dashboard');
    expect(fmt).toContain('b: Quoted ← back');
    expect(fmt).toContain('c: Sync ↔ peers');
    expect(fmt).toContain('a -> b: next → done');
    expect(fmt).toContain('d: "ends with semi;"');
    expect(fmt).toContain('d -> a: "SELECT 1;"');
    expect(fmt).not.toContain('Login -> Dashboard');
    expect(outline(doc)).toContain('Login → Dashboard');
    expect(outline(doc)).toContain('ends with semi;');
    const svg = renderSvg(layout(doc));
    expect(svg).toContain('→');
    expect(svg).toContain('←');
    expect(svg).toContain('↔');
    expect(svg).toContain('SELECT 1;');
    expect(svg).not.toContain('Login -&gt; Dashboard');
    expect(print(parse(fmt).doc)).toBe(fmt);
  });

  it('still parses unicode arrows as edges and a semicolon outside the label', () => {
    const { doc, diagnostics } = parse('flowchart TD;\na → b;\nb ← c;\na ↔ c;\ndirection: right;\ntype: sequence;\nstyle a fill:#f00;\n');
    expect(diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    expect(doc.meta.direction).toBe('right');
    expect(doc.meta.type).toBe('sequence');
    expect([...doc.edges.keys()].sort()).toEqual(['a->b', 'a->c', 'c->b']);
    expect(doc.edges.get('a->c')!.arrow).toBe('both');
    expect(doc.edges.get('c->b')!.from).toBe('c');
    expect(doc.nodes.get('a')!.style?.role).toBe('error');
    const commented = parse('a → b #later\n');
    expect(commented.doc.edges.has('a->b')).toBe(true);
    expect(commented.doc.nodes.get('b')!.label).toBe('b');
    expect(commented.diagnostics.map(d => d.message).join('\n')).toMatch(/#later/);
  });

  it('keeps arrows in shape labels, pipe labels, notes, group titles and sequence messages', () => {
    const { doc, diagnostics } = parse([
      'type: sequence',
      'group g: Tier → peers;',
      'group Login → Dashboard',
      'A[Login → Dash] → B',
      'p: API',
      'q: DB',
      'p →|next → done| q',
      'p → q: SELECT 1;',
      'note on p: see ← back;',
      'loop until → ready {',
      '  p -> q: again →',
      '}',
      'title: Hello → World;',
      'a: Label [pill];',
      'b: "SELECT 1;";',
    ].join('\n'));
    expect(diagnostics.filter(d => d.severity === 'error'), diagnostics.map(d => d.message).join('\n')).toEqual([]);
    expect(doc.groups.get('g')!.label).toBe('Tier → peers;');
    expect([...doc.groups.values()].some(g => g.label === 'Login → Dashboard')).toBe(true);
    expect(doc.nodes.get('A')!.label).toBe('Login → Dash');
    expect(doc.edges.has('A->B')).toBe(true);
    expect(doc.edges.get('p->q')!.label).toBe('next → done');
    expect(doc.edges.get('p->q#2')!.label).toBe('SELECT 1;');
    expect([...doc.nodes.values()].find(n => n.shape === 'note')!.label).toBe('see ← back;');
    expect([...doc.groups.values()].find(g => g.style?.frame === 'loop')!.label).toBe('until → ready');
    expect(doc.edges.get('p->q#3')!.label).toBe('again →');
    expect(doc.meta.title).toBe('Hello → World');
    expect(doc.nodes.get('a')).toMatchObject({ label: 'Label', shape: 'pill' });
    expect(doc.nodes.get('b')!.label).toBe('SELECT 1;');
    expect(print(parse(print(doc)).doc)).toBe(print(doc));
  });
});

describe('mermaid sequence text (B-30)', () => {
  it('keeps # and ; in message text', () => {
    const text = toMermaid(parse('type: sequence\na: A\nb: B\na -> b: fix issue #42; retry\n').doc);
    expect(text).not.toMatch(/fix issue {2}42/);
    expect(text).toContain('#35;');
    expect(text).toContain('#59;');
  });
});
