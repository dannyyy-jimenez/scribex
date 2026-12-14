import { expect, it } from 'vitest';
import { parse } from '@scribex/core';
import { directionHint, layout } from '@scribex/layout';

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
