// Scribex colours by meaning: requested colours become the nearest role, with a warning, and are never stored or drawn.
import { expect, it } from 'vitest';
import { nearestRole, parse, parseOps, print } from '@scribex/core';
import { layout } from '@scribex/layout';
import { renderSvg } from '@scribex/render-svg';

it('maps colours to the nearest role by hue', () => {
  const cases: [string, string | undefined][] = [
    ['#ff0000', 'error'], ['#ffcccc', 'error'], ['crimson', 'error'], ['hotpink', 'error'],
    ['orange', 'infra'], ['#fff4e8', 'infra'], ['gold', 'infra'],
    ['green', 'compute'], ['#e8f3e9', 'compute'], ['lightgreen', 'compute'],
    ['blue', 'api'], ['#eaf2fc', 'api'], ['rgb(30, 144, 255)', 'api'], ['purple', 'api'],
    ['slategray', 'storage'], ['#eef0f6', 'storage'], ['hsl(220, 20%, 50%)', 'storage'],
    ['gray', 'external'], ['#f4f4f5', 'external'], ['black', 'external'], ['white', 'external'],
    ['url(x)', undefined], ['var(--x)', undefined], ['#12345', undefined], ['notacolour', undefined],
  ];
  for (const [c, role] of cases) expect([c, nearestRole(c)]).toEqual([c, role]);
});

it('[fill=…] becomes a role with a warning; an explicit role wins; non-colours are ignored', () => {
  const { doc, diagnostics } = parse(`a: Alpha [fill=#ff0000, stroke=#00ff00]
b: Beta [api, fill=red]
c: C [fill=url(https://evil.test/x)]
a -> b [stroke=orange]
group g: G [fill=lightgreen] {
  c
}`);
  expect(doc.nodes.get('a')!.style).toEqual({ role: 'error' });
  expect(doc.nodes.get('b')!.style).toEqual({ role: 'api' });
  expect(doc.nodes.get('c')!.style ?? {}).toEqual({});
  expect([...doc.edges.values()][0].style).toEqual({ role: 'infra' });
  expect(doc.groups.get('g')!.style).toEqual({ role: 'compute' });
  expect(diagnostics.every(d => d.severity === 'warning')).toBe(true);
  expect(diagnostics.map(d => [d.line, d.message])).toEqual([
    [1, "'fill=#ff0000, stroke=#00ff00' read as role error: Scribex colours by meaning, not by value"],
    [2, "'fill=red' ignored: the role (api) sets the colour"],
    [3, "'fill=url(https://evil.test/x)' ignored: not a colour"],
    [4, "'stroke=orange' read as role infra: Scribex colours by meaning, not by value"],
    [5, "'fill=lightgreen' read as role compute: Scribex colours by meaning, not by value"],
  ]);
  expect(diagnostics[0].hint).toContain('write [error] instead');
  // nothing of the requested values reaches the canonical source or the picture
  const svg = renderSvg(layout(doc));
  for (const v of ['#ff0000', '#00ff00', 'evil.test', 'lightgreen']) { expect(print(doc)).not.toContain(v); expect(svg).not.toContain(v); }
});

it('Mermaid style, classDef and class become roles; linkStyle is still ignored', () => {
  const { doc, diagnostics } = parse(`graph TD
a[Alpha]-->b[Beta]
b-->c[(Store)]
style a fill:#ffcccc,stroke:#cc0000,stroke-width:2px,color:#660000
classDef cool fill:#e0e8ff,stroke:#3355aa,stroke-dasharray:4
class b cool
linkStyle 0 stroke:red`);
  expect(doc.nodes.get('a')!.style).toEqual({ role: 'error' });
  expect(doc.nodes.get('b')!.style).toEqual({ role: 'api', dashed: 'true' });
  expect(doc.nodes.get('b')!.label).toBe('Beta');
  expect(diagnostics.map(d => d.message)).toEqual([
    "'fill=#ffcccc, stroke=#cc0000, color=#660000' read as role error: Scribex colours by meaning, not by value",
    "'fill=#e0e8ff, stroke=#3355aa' read as role api: Scribex colours by meaning, not by value",
    "ignored unsupported statement 'linkStyle'",
  ]);
});

it('a colour stored before colours became roles can be cleared, and is never drawn', () => {
  const base = parse('a: Alpha [api]').doc;
  base.nodes.get('a')!.style = { role: 'api', fill: '#ff0000' }; // as an old commit left it
  expect(renderSvg(layout(base))).not.toContain('#ff0000');
  const { ops, diagnostics } = parseOps('~ a [fill=]', 'patch', base);
  expect(diagnostics).toEqual([]);
  expect(ops).toEqual([{ op: 'put_node', id: 'a', style: { fill: null }, row: 1 }]);
});
