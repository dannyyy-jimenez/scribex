import { expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { parse } from '@scribex/core';
import { layout } from '@scribex/layout';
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
