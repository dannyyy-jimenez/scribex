import { describe, expect, it } from 'vitest';
import { parse, patchText } from '@scribex/core';

describe('patch label changes (B-55)', () => {
  it('does not warn when a patch replaces a label, and still warns on a second declaration in the patch', () => {
    const base = parse('db: Postgres\napi -> db\n').doc;
    const changed = patchText(base, '~ db: Postgres 16\n');
    expect(changed.ok).toBe(true);
    expect(changed.problems).toEqual([]);
    expect(changed.doc.nodes.get('db')?.label).toBe('Postgres 16');

    const again = patchText(base, 'a: Old\n');
    const dup = patchText(again.doc, '~ a: New\n~ a: Newer\n');
    expect(dup.problems).toHaveLength(1);
    expect(dup.problems[0]).toMatch(/declared again/);
    expect(dup.problems[0]).toMatch(/'New'/);
    expect(dup.doc.nodes.get('a')?.label).toBe('Newer');

    const doc = parse('a: First\na: Second\n');
    expect(doc.diagnostics.some(d => /declared again/.test(d.message))).toBe(true);
  });
});
