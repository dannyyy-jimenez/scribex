import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { coding, parse, print } from '@scribex/core';

const hold = readFileSync(new URL('../../../examples/inventory-hold.dgm', import.meta.url), 'utf8');

it('reads a code diagram: consumers first, files once each, one step per bound message', () => {
  const { doc, diagnostics } = parse(hold);
  expect(diagnostics).toEqual([]);
  const code = coding(doc)!;
  expect(code.participants).toEqual(['checkout', 'api', 'stock']);
  expect(code.files).toEqual([
    { path: 'src/api/holds.ts', change: 'edited' }, { path: 'src/stock/hold.ts', change: 'new' }, { path: 'src/http/errors.ts', change: 'existing' }]);
  expect(code.steps.map(s => s.ref)).toEqual(['M1', 'M2', 'M3', 'M4', 'M5']);
  expect(code.steps[1].vars).toEqual(['key', 'sku', 'qty', 'available']);
  expect(parse(print(doc)).doc).toEqual(doc);
});

it('numbers bound messages without a ref and leaves plain diagrams alone', () => {
  expect(coding(parse('type: sequence\na: A\nb: B\na -> b: x').doc)).toBeUndefined();
  const code = coding(parse('type: sequence\na: A\nb: B\na -> b: x [ref=M1, tests="T1"]\nb -.-> a: y [file=src/b.ts, change=new]').doc)!;
  expect([...code.refs.values()]).toEqual(['M1', 'M2']);
});

it('rejects bad bindings with a readable error', () => {
  const bad = (src: string) => () => coding(parse('type: sequence\na: A\nb: B\n' + src).doc);
  expect(bad('a -> b: x [ref=M1]\nb -> a: y [ref=M1]')).toThrow(/duplicate ref M1/);
  expect(bad('a -> b: x [file=/etc/passwd, change=new]')).toThrow(/relative file path/);
  expect(bad('a -> b: x [file=src/a.ts, change=new]\nb -> a: y [file=src/a.ts, change=edited]')).toThrow(/Conflicting change/);
  expect(bad('a -> b: x [file=src/a.ts, change=moved]')).toThrow(/new, edited or existing/);
  expect(() => coding(parse('consumers: a\na: A\nb: B\na -> b').doc)).toThrow(/type: sequence/);
});

it('marks participants whose files are all existing as unchanged', () => {
  const doc = parse(`type: sequence
a: App
b: Service
c: Store
d: Mail
a -> b: call [file=src/b.ts, change=edited]
b -> c: read [file=src/c.ts, change=existing]
c -.-> b: rows [file=src/c.ts, change=existing]
b -.-> a: done [file=src/b.ts, change=edited]
b -> d: send`).doc;
  // a has no files of its own, b changes, c only reads, d is not bound to code
  expect(coding(doc)!.unchanged).toEqual(['c']);
});
