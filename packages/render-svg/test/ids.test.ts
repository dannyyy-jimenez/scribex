import { expect, it } from 'vitest';
import { parse } from '@scribex/core';
import { layout } from '@scribex/layout';
import { renderSvg } from '@scribex/render-svg';

it('gives a light and a dark render of one scene different ids (B-70)', () => {
  const scene = layout(parse('title: Checkout\na: API [api]\nb: DB [storage]\na -> b').doc);
  const id = (svg: string) => svg.match(/id="(scribex-title-[^"]+)"/)![1];
  const light = renderSvg(scene, { theme: 'light' });
  const dark = renderSvg(scene, { theme: 'dark' });
  const scoped = renderSvg(scene, { theme: 'light', scoped: true });
  expect(id(light)).toMatch(/^scribex-title-[0-9a-z]+$/);
  expect(id(light)).not.toBe(id(dark));
  expect(id(scoped)).not.toBe(id(light));
  expect(light).toContain(`aria-labelledby="${id(light)} scribex-desc-${id(light).slice('scribex-title-'.length)}"`);
  // the default CLI svg stays unscoped; only the ids carry the theme
  expect(light.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width=')).toBe(true);
  expect(scoped).toMatch(/<svg[^>]* class="sx-/);
  expect(renderSvg(scene, { theme: 'light' })).toBe(light);
});

it('draws edges in on request: highlighted ones, every one, or a given list', () => {
  const sc = layout(parse('a: A [api]\nb: B [compute]\nc: C [storage]\na -> b\nb -> c\na -> c: async [dashed]').doc, { reading: false });
  const plain = renderSvg(sc);
  expect(plain).not.toContain('sx-anim');
  expect(plain).not.toContain('pathLength');
  const all = renderSvg(sc, { animate: true, scoped: true });
  expect(all).toMatch(/^<svg [^>]*class="sx-[0-9a-z]+ sx-anim"/);
  expect(all.match(/class="sx-dr"/g)).toHaveLength(3);
  expect(all.match(/pathLength="1"/g)).toHaveLength(2);           // the dashed edge fades instead
  expect(all).toContain('class="sx-drl"');                         // its label fades in after it
  expect(all).toContain('@keyframes sx-draw');
  expect(all).not.toMatch(/:where\([^)]*\) @keyframes/);           // keyframes stay out of the palette scoping
  const hl = structuredClone(sc);
  hl.edges.find(e => e.from === 'b')!.style = { highlight: 'true' };
  expect(renderSvg(hl, { animate: true }).match(/class="sx-dr"/g)).toHaveLength(1);
  const one = renderSvg(sc, { animate: [sc.edges[0].id] });
  expect(one.match(/class="sx-dr"/g)).toHaveLength(1);
  expect(renderSvg(sc, { animate: ['nope'] })).not.toContain('sx-anim');
});
