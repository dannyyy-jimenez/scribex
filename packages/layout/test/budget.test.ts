import { describe, expect, it } from 'vitest';
import { parse, patchText } from '@scribex/core';
import { DiagramError, diagnose, layout } from '@scribex/layout';

describe('layout time budget (B-43)', () => {
  it('stops with the time-budget error instead of running the later phases', () => {
    const doc = parse('a: A\nb: B\nc: C\na -> b -> c\nb -> a\n').doc;
    expect(() => layout(doc, { budgetMs: 0 })).toThrow(DiagramError);
    try {
      layout(doc, { budgetMs: 0 });
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).toMatch(/Layout stopped: this diagram exceeded the time budget/);
    }
  });

  it('still lays out a small diagram on the default budget', () => {
    const scene = layout(parse('a: A\nb: B\na -> b\n').doc);
    expect(scene.nodes.map(n => n.id).sort()).toEqual(['a', 'b']);
  });

  it('reports a patched chart error on the stored source line (B-26)', () => {
    const doc = parse('type: pack\n\n\na: A [value=1]\nb: B [value=2]\n').doc;
    const patched = patchText(doc, '~ b [value=-3]\n');
    const line = diagnose(patched.doc).find(d => /positive finite value/.test(d.message))?.line;
    expect(line).toBe(5);
  });
});
