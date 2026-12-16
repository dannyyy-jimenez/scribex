import { describe, expect, it } from 'vitest';
import { parse } from '@scribex/core';
import { DiagramError, LIMITS, diagnose, layout } from '@scribex/layout';
import { renderSvg } from '@scribex/render-svg';

describe('chart diagnostics (B-06)', () => {
  it('reports every bad value with its line and does not throw a raw stack', () => {
    const src = ['type: pack', 'a: A [value=0]', 'b: B [value=-5]', 'c: C [value=abc]'].join('\n');
    const { doc } = parse(src);
    const found = diagnose(doc);
    expect(found.map(d => d.line)).toEqual([2, 3, 4]);
    expect(found.every(d => /positive finite value/.test(d.message))).toBe(true);
    expect(() => layout(doc)).toThrow(DiagramError);
    try { layout(doc); } catch (e) {
      expect(e).toBeInstanceOf(DiagramError);
      expect(String((e as Error).stack)).not.toMatch(/hierarchy\.ts/);
      expect((e as DiagramError).message).toMatch(/line 2:/);
      expect((e as DiagramError).message).toMatch(/line 4:/);
    }
  });

  it('reports a sankey cycle and a heatmap with no column', () => {
    const sankey = parse('type: sankey\na: A\nb: B\na -> b [value=1]\nb -> a [value=1]\n').doc;
    const cycle = diagnose(sankey).find(d => /closes a cycle/.test(d.message));
    expect(cycle).toMatchObject({ line: 5, severity: 'error', message: 'b -> a closes a cycle a -> b -> a' });
    const heat = parse('type: heatmap\na: Row [value=1]\n').doc;
    expect(diagnose(heat).some(d => /column/.test(d.message) && d.line === 2)).toBe(true);
  });

  it('points a sankey self-loop at the edge that closes it (B-78)', () => {
    const found = diagnose(parse('type: sankey\na: A\na -> a [value=10]\n').doc);
    const cycle = found.find(d => /closes a cycle/.test(d.message));
    expect(cycle).toMatchObject({ line: 3, severity: 'error', message: 'a -> a closes a cycle a -> a' });
    expect(() => layout(parse('type: sankey\na: A\nb: B\na -> b [value=10]\nb -> a [value=5]\n').doc)).toThrow(/line 5: b -> a closes a cycle a -> b -> a/);
  });
});

describe('limits (B-08)', () => {
  it('rejects deep nesting before layout, with a clear error', () => {
    let src = 'a: A\nb: B\na -> b\n';
    for (let i = 0; i < LIMITS.depth + 5; i++) src = `group g${i}: G${i} {\n${src}}`;
    const doc = parse(src).doc;
    const found = diagnose(doc);
    expect(found.some(d => /nesting is \d+ levels/.test(d.message))).toBe(true);
    expect(() => layout(doc)).toThrow(DiagramError);
  });
});

describe('sunburst coordinates (B-13)', () => {
  it('rounds sector paths to one decimal so runtimes cannot disagree on a last digit', () => {
    const doc = parse('type: sunburst\na: A [value=1]\nb: B [value=3]\nc: C [value=2]\n').doc;
    const svg = renderSvg(layout(doc));
    const paths = [...svg.matchAll(/<path[^>]* d="([^"]+)"/g)].map(m => m[1]);
    expect(svg).toContain('role="img"');
    expect(svg).toContain('<title');
    expect(paths.length).toBeGreaterThan(0);
    for (const d of paths) for (const num of d.matchAll(/-?\d+\.\d+/g))
      expect(num[0].split('.')[1].length, num[0]).toBeLessThanOrEqual(1);
    expect(svg).toBe(renderSvg(layout(doc)));
  });
});
