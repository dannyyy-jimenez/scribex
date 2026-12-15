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
