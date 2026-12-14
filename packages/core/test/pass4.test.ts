import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { diffText, lineOf, parse, patchText, planIntent, PlanError, print } from '@scribex/core';
import { toMermaid } from '../../cli/src/mermaid.ts';

describe('mermaid reserved ids and empty labels (B-44)', () => {
  it('aliases reserved ids and emits a label Mermaid accepts when the text is empty', () => {
    const doc = parse('graph: Social graph\nend: Done\ngraph -> end\na: ""\ngroup g: "" {\n  b: B\n}\n').doc;
    const text = toMermaid(doc);
    expect(text).toContain('n_graph');
    expect(text).toContain('n_end');
    expect(text).not.toMatch(/(^|\n)\s*graph\[/);
    expect(text).not.toMatch(/(^|\n)\s*end\[/);
    expect(text).not.toContain('[""]');
    expect(text).toContain('[" "]');
    const gallery = toMermaid(parse(readFileSync(new URL('../../../gallery/30-twitter-timeline-fanout/diagram.dgm', import.meta.url), 'utf8')).doc);
    expect(gallery).toContain('n_graph');
    expect(gallery).not.toMatch(/(^|\n)\s*graph\[/);
  });
});

describe('sequence notes with a missing target (B-45)', () => {
  it('does not emit Note over with no participant', () => {
    const text = toMermaid(parse('type: sequence\na: A\nb: B\na -> b: hi\nnote over zz: missing\n').doc);
    expect(text).not.toMatch(/Note over\s*:/);
    expect(text).not.toContain('missing');
    expect(text).toContain('a->>b: hi');
  });
});

describe('group becomes a node that has edges (B-46)', () => {
  it('round-trips the diff', () => {
    const a = parse('group v: V {\n  p: P\n}\nq: Q\nq -> p\n').doc;
    const b = parse('v: V\nq: Q\nq -> v\nv -> q\n').doc;
    const patched = patchText(a, diffText(a, b));
    expect(patched.ok, patched.problems.join('\n')).toBe(true);
    expect(patched.doc.groups.has('v')).toBe(false);
    expect(patched.doc.nodes.get('v')?.label).toBe('V');
    expect(patched.doc.edges.has('q->v')).toBe(true);
    expect(patched.doc.edges.has('v->q')).toBe(true);
    expect(print(patched.doc)).toBe(print(b));
  });
});

describe('quoted ids that slug together (B-47)', () => {
  it('keeps the sources distinct and does not invent a self-loop', () => {
    const { doc, diagnostics } = parse('"😀 x": Smile\nx: Plain\n"a b": One\n"a_b": Two\n"😀 x" -> x\n');
    expect(doc.nodes.size).toBe(4);
    expect([...doc.nodes.values()].map(n => n.label).sort()).toEqual(['One', 'Plain', 'Smile', 'Two']);
    expect([...doc.edges.values()].some(e => e.from === e.to)).toBe(false);
    const warning = diagnostics.map(d => d.message).join('\n');
    expect(warning).toMatch(/would share the id/);
    expect(diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  });
});

describe('percent comments (B-48)', () => {
  it('keeps %% inside a word and still treats a spaced %% as a comment', () => {
    const kept = parse('d: Progress 100%% done\n');
    expect(kept.doc.nodes.get('d')?.label).toBe('Progress 100%% done');
    expect(kept.diagnostics).toEqual([]);
    const cut = parse('d: Progress 100 %% done\n');
    expect(cut.doc.nodes.get('d')?.label).toBe('Progress 100');
    const whole = parse('%% a comment\na: A\n');
    expect(whole.doc.nodes.has('a')).toBe(true);
    expect(whole.doc.nodes.size).toBe(1);
  });
});

describe('plan keys that start with an underscore (B-49)', () => {
  it('says the key must start with a letter or digit', () => {
    const bad = parse('intent: U\ntask: _wave1\nowns: a.ts\ncheck: t\n_wave1: First\n').doc;
    const dep = parse('intent: U\ntask: b\nneeds: _wave1\nowns: b.ts\ncheck: t\nb: B\n').doc;
    try {
      planIntent([{ doc: bad, ref: 'a.dgm' }, { doc: dep, ref: 'b.dgm' }]);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(PlanError);
      const problems = (e as PlanError).problems.join('\n');
      expect(problems).toMatch(/start with a letter or digit/);
      expect(problems).not.toMatch(/letters, digits, '-', '_' and '.'/);
      expect(problems).toMatch(/needs '_wave1' is not a task key; keys start with a letter or digit/);
    }
  });
});

describe('anchor and stored source lines (B-26)', () => {
  it('names the patch line of a missing anchor', () => {
    const base = parse('type: sequence\nc: Client\ns: Server\nc -> s: one\n').doc;
    const patched = patchText(base, '~ s -> s: loop [after=typo]\n');
    expect(patched.ok).toBe(false);
    expect(patched.problems.join('\n')).toMatch(/line \d+: anchor: no message 'typo'/);
  });

  it('keeps the stored source line when a patch changes a node', () => {
    const doc = parse('type: pack\n\n\na: A [value=1]\nb: B [value=2]\n').doc;
    expect(lineOf(doc.nodes.get('b'))).toBe(5);
    const patched = patchText(doc, '~ b [value=-3]\n');
    expect(lineOf(patched.doc.nodes.get('b'))).toBe(5);
  });
});
