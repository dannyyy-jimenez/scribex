import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parse } from '@scribex/core';
import { directionHint, layout, layoutNotes } from '@scribex/layout';

const hint = (source: string, minNodes?: number) => {
  const { doc } = parse(source);
  return directionHint(doc, layout(doc), d => layout(d), minNodes);
};
const fan = (direction: string) => {
  let s = `direction: ${direction}\nroot: Root\nsink: Sink\n`;
  for (let i = 0; i < 24; i++) s += `l${i}: Leaf ${i}\nroot -> l${i}\nl${i} -> sink\n`;
  return s;
};

it('suggests the other axis when it is clearly better', () => {
  expect(hint(fan('down'))).toMatch(/^direction: right scores \d+(\.\d+)? instead of \d+(\.\d+)? /);
});

it('is silent when the current axis is already the better one, or the diagram is small or not a flowchart', () => {
  expect(hint(fan('right'))).toBeUndefined();
  expect(hint(fan('down'), 100)).toBeUndefined();
  expect(hint('type: sequence\n' + fan('down').replace('direction: down\n', ''))).toBeUndefined();
});

it('suggests down when a right-hand layout is wider than 4:1', () => {
  const returns = readFileSync(new URL('./fixtures/returns.dgm', import.meta.url), 'utf8');
  expect(hint(returns)).toBeUndefined();
  expect(hint(returns.replace('direction: down', 'direction: right'))).toMatch(/^direction: down scores 92\.9 instead of 87\.2 /);
});

it('names an edge drawn through a node', () => {
  expect(layoutNotes({ edgeThroughNode: 0 })).toEqual([]);
  expect(layoutNotes({ edgeThroughNode: 1 })).toEqual(['1 edge passes through a node']);
  expect(layoutNotes({ edgeThroughNode: 2 })).toEqual(['2 edges pass through a node']);
});
