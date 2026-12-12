import { describe, expect, it } from 'vitest';
import { parse, parseDoc } from '@scribex/core';
import { layout, layoutFlowchart } from '@scribex/layout';

const strip = (s: object) => JSON.stringify({ ...s, stats: 0 });

describe('lean entry points', () => {
  it('layoutFlowchart matches layout on flowcharts and state diagrams', () => {
    for (const src of [
      'a -> b, c\nb -> d\nc -> d\ngroup g: G {\n  b\n  c\n}\nnote on a: hello',
      'start [initial]\nbusy: Busy [round]\ndone [final]\nstart -> busy -> done',
    ]) {
      const doc = parseDoc(src).doc;
      expect(strip(layoutFlowchart(doc))).toBe(strip(layout(doc)));
    }
  });

  it('layoutFlowchart names the full layout for other kinds', () => {
    for (const type of ['sequence', 'pack', 'heatgraph'])
      expect(() => layoutFlowchart(parseDoc(`type: ${type}\na: A [value=1]\nb: B [value=2]`).doc)).toThrow(/use layout from @scribex\/layout/i);
  });

  it('parseDoc is an alias of parse', () => {
    expect(parseDoc).toBe(parse);
  });
});
