import { describe, expect, it } from 'vitest';
import { diffText, parse, patchText, print, versionOf } from '@scribex/core';

const seq = (msgs: string[]) => parse(['type: sequence', 'c: Client', 's: Server', 'd: DB', ...msgs].join('\n')).doc;

describe('sequence insert (B-01)', () => {
  const a = seq(['c -> s: request', 's -> d: query', 'd -> s: rows', 's -> c: response']);
  const b = seq(['c -> s: request', 's -> s: validate', 's -> d: query', 'd -> s: rows', 's -> c: response']);

  it('diff emits a positional insert and patch(diff) reprints the target', () => {
    const text = diffText(a, b);
    expect(text).toMatch(/\[after=c->s\]/);
    const patched = patchText(a, text);
    expect(patched.ok).toBe(true);
    expect([...patched.doc.edges.keys()]).toEqual([...b.edges.keys()]);
    expect(print(patched.doc)).toBe(print(b));
    expect(versionOf(patched.doc)).toBe(versionOf(b));
  });

  it('honours [after=] and [before=] on an edge and does not store them', () => {
    const mid = patchText(a, '+ s -> s: validate [after=c->s]');
    expect([...mid.doc.edges.keys()]).toEqual(['c->s', 's->s', 's->d', 'd->s', 's->c']);
    expect(mid.doc.edges.get('s->s')!.style?.after).toBeUndefined();
    const first = patchText(a, '+ s -> s: validate [before=c->s]');
    expect([...first.doc.edges.keys()][0]).toBe('s->s');
    expect(print(parse(print(mid.doc)).doc)).toBe(print(mid.doc));
  });
});

describe('group cycles (B-04)', () => {
  it('diagnoses a parent cycle and still prints both groups and their nodes', () => {
    const { doc, diagnostics } = parse('group a: A [parent=b] {\n  x: X\n}\ngroup b: B [parent=a] {\n  y: Y\n}\nx -> y\n');
    expect(diagnostics.some(d => d.severity === 'error' && /cycle/i.test(d.message))).toBe(true);
    const text = print(doc);
    expect(text).toContain('x: X');
    expect(text).toContain('y: Y');
    expect(text).toContain('group a');
    expect(text).toContain('group b');
    const again = parse(text);
    expect(again.doc.groups.size).toBe(2);
    expect(again.doc.nodes.get('x')!.label).toBe('X');
    expect(again.doc.nodes.get('y')!.label).toBe('Y');
    expect(print(again.doc)).toBe(text);
  });
});

describe('hash in labels (B-05)', () => {
  it('keeps # inside labels and still treats a leading # as a comment', () => {
    const { doc, diagnostics } = parse([
      'a -> b: fix issue #42',
      'b: Tags | #hot #cold [api]',
      'c: PR #7 merged',
      '# this is a comment',
      'd: kept // not a comment start',
      'e: real label // dropped',
    ].join('\n'));
    expect(diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    expect(doc.edges.get('a->b')!.label).toBe('fix issue #42');
    expect(doc.nodes.get('b')!.label).toBe('Tags | #hot #cold');
    expect(doc.nodes.get('c')!.label).toBe('PR #7 merged');
    expect(doc.nodes.has('this')).toBe(false);
    expect(doc.nodes.get('e')!.label).toBe('real label');
    expect(parse(print(doc)).doc.edges.get('a->b')!.label).toBe('fix issue #42');
  });
});

describe('silent syntax (B-16, B-17)', () => {
  it('rejects attributes written before the colon instead of inventing a node', () => {
    const { doc, diagnostics } = parse('a -> b [dashed]: label\n');
    expect(diagnostics.some(d => d.severity === 'error' && /after the label/.test(d.message))).toBe(true);
    expect(doc.nodes.has('b_dashed')).toBe(false);
  });

  it('warns on unknown type, theme, spacing, focus, missing note targets, duplicate labels and empty frames', () => {
    const { diagnostics } = parse([
      'type: banana',
      'theme: neon',
      'spacing: -5',
      'focus: a, nope',
      'a: First',
      'a: Second',
      'note on ghost: ?',
      'c: C',
      's: S',
      'type: sequence',
      'alt empty: nothing {',
      '}',
    ].join('\n'));
    const msgs = diagnostics.map(d => d.message).join('\n');
    expect(msgs).toMatch(/unknown type 'banana'/);
    expect(msgs).toMatch(/unknown theme 'neon'/);
    expect(msgs).toMatch(/unknown spacing '-5'/);
    expect(msgs).toMatch(/focus target 'nope'/);
    expect(msgs).toMatch(/declared again/);
    expect(msgs).toMatch(/note target 'ghost'/);
    expect(msgs).toMatch(/empty frame/);
  });

  it('warns when a patch endpoint is a near-miss of an existing id', () => {
    const base = parse('db: Database\napi -> db\n').doc;
    const r = patchText(base, '+ api -> dbb: typo');
    expect(r.problems.join(' ')).not.toMatch(/error/);
    expect(r.ok).toBe(true);
    // the warning is a parse diagnostic, surfaced as a problem line
    expect(r.problems.some(p => /dbb/.test(p) && /db/.test(p))).toBe(true);
  });

  it('draws a note that follows a closed frame outside that frame', () => {
    const { doc, diagnostics } = parse([
      'type: sequence',
      'c: Client',
      's: Server',
      'alt choice: pay {',
      '  c -> s: charge',
      '}',
      'note over c, s: hello',
    ].join('\n'));
    expect(diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    const note = [...doc.nodes.values()].find(n => n.shape === 'note')!;
    expect(note.style?.in).toBeUndefined();
    expect(note.style?.after).toBe('c->s');
    const printed = print(doc);
    const noteAt = printed.indexOf('note over');
    const closeAt = printed.indexOf('}');
    expect(noteAt).toBeGreaterThan(closeAt);
  });
});
