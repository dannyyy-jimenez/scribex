import { expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { parse } from '@scribex/core';
import { layout } from '@scribex/layout';
import { THEMES, scopeCss, themeClass } from '@scribex/render-svg';
import { ScribexDiagram, ScribexReplay, parseLink, viewUrl } from '@scribex/react';

const scene = layout(parse('title: Checkout\nweb: Web [external]\napi: API [api]\nweb -> api: HTTPS').doc);

it('renders the diagram on the server when given a scene', () => {
  const html = renderToString(<ScribexDiagram scene={scene} theme="dark" />);
  expect(html).toContain('<svg');
  expect(html).toContain('max-width:' + scene.width + 'px');
  expect(html).toContain('aria-label="Diagram: Checkout"');
  expect(html).toContain('<li>Web to API: HTTPS</li>');
});

it('renders without a scene or window (fetches happen in the browser)', () => {
  expect(renderToString(<ScribexDiagram src="https://scribex.dev/d/ID.scene.json?k=K" fallback={<p>Loading</p>} />)).toContain('Loading');
  expect(renderToString(<ScribexReplay link="https://scribex.dev/d/ID.html?k=K" />)).toContain('Loading…');
});

it('turns any form of a share link into the view it needs', () => {
  for (const link of ['https://scribex.dev/d/ID.html?k=K', 'https://scribex.dev/d/ID.svg?k=K&at=X&theme=dark', 'https://scribex.dev/d/ID?k=K'])
    expect(parseLink(link).base).toBe('https://scribex.dev/d/ID');
  expect(viewUrl('https://scribex.dev/d/ID.html?exp=1&sig=S', 'scene.json', { at: 'A', compare: '1' }))
    .toBe('https://scribex.dev/d/ID.scene.json?exp=1&sig=S&at=A&compare=1');
  expect(viewUrl('https://scribex.dev/demo/checkout', 'log.json')).toBe('https://scribex.dev/demo/checkout.log.json');
});

it('ships a styled replay player that can be retitled or left unstyled', () => {
  const html = renderToString(<ScribexReplay link="https://scribex.dev/d/ID.html?k=K" theme="dark" title="Checkout history" />);
  expect(html).toContain('data-scribex-replay=""');
  expect(html).toContain('data-dark=""');
  expect(html).toContain('<style>');
  expect(html).toContain('Checkout history');
  for (const label of ['Previous step', 'Play the build', 'Next step', 'Steps', 'Run log']) expect(html).toContain(`aria-label="${label}"`);
  const bare = renderToString(<ScribexReplay link="https://scribex.dev/d/ID.html?k=K" unstyled />);
  expect(bare).not.toContain('<style>');
  expect(bare).toContain('Loading…');
  expect(bare).not.toContain('Checkout history');
});

it('scopes a server-rendered diagram\'s styles to its own theme', () => {
  const light = renderToString(<ScribexDiagram scene={scene} theme="light" />), dark = renderToString(<ScribexDiagram scene={scene} theme="dark" />);
  const cls = (h: string) => /<svg[^>]*class="(sx-[a-z0-9]+)"/.exec(h)![1];
  expect(cls(light)).not.toBe(cls(dark));
  expect(light).toContain(`:where(.${cls(light)}) .n`);
  expect(light).not.toMatch(/<style>\.n\{/);
});

it('scopes every selector without adding specificity, and keys the scope by palette', () => {
  expect(scopeCss('.a,.b .c{fill:red}.d{x:1}', 'sx-1')).toBe(':where(.sx-1) .a,:where(.sx-1) .b .c{fill:red}:where(.sx-1) .d{x:1}');
  expect(themeClass(THEMES.light)).not.toBe(themeClass(THEMES.dark));
  expect(themeClass(THEMES.light)).toBe(themeClass({ ...THEMES.light }));
});
