import { expect, it } from 'vitest';
import { parse } from '@scribex/core';
import { sitePage } from '../src/landing.ts';
import { demoView } from '../src/demo.ts';

const get = (path: string, method = 'GET') => { const url = new URL('https://example.org' + path); return sitePage(new Request(url, { method }), url); };

it('serves the demo history in the share-link format, with highlighted changes on request', () => {
  const log = JSON.parse(demoView('checkout', 'log.json', null, false)!);
  expect(log).toHaveLength(5);
  expect(log.map((c: { key: string }) => c.key)).toEqual([...log.map((c: { key: string }) => c.key)].sort());
  const first = JSON.parse(demoView('checkout', 'scene.json', log[0].key, true)!);
  expect(first.guide).toBeUndefined();
  const third = JSON.parse(demoView('checkout', 'scene.json', log[2].key, true)!);
  expect(third.guide.join(' ')).toContain('Redis');
  expect(third.nodes.find((n: { id: string }) => n.id === 'cache').style.highlight).toBe('true');
  // the plain scene is unchanged by compare, and the head is the last version
  expect(JSON.parse(demoView('checkout', 'scene.json', log[2].key, false)!).guide).toBeUndefined();
  expect(demoView('checkout', 'scene.json', null, false)).toBe(demoView('checkout', 'scene.json', log[4].key, false));
  expect(demoView('nope', 'log.json', null, false)).toBeNull();
});

it('serves docs, the viewer and the sample with scripts from this origin only', async () => {
  const docs = (await get('/docs'))!;
  expect(docs.headers.get('content-security-policy')).toContain("script-src 'self' https://static.cloudflareinsights.com");
  expect(docs.headers.get('content-security-policy')).toContain('https://cloudflareinsights.com');
  const html = await docs.text();
  for (const id of ['connect', 'replay', 'links', 'embed', 'sample', 'syntax', 'tools', 'cli', 'self-host']) expect(html).toContain(`id="${id}"`);
  expect(html).toContain('data-replay="/demo/checkout"');
  expect(html).not.toMatch(/<script(?![^>]*src=)/);
  const viewer = (await get('/d/AAAAAAAAAAAAAAAAAAAAAA.html'))!;
  expect(viewer.headers.get('x-robots-tag')).toContain('noindex');
  expect(viewer.headers.get('referrer-policy')).toBe('no-referrer');
  expect(await viewer.text()).toContain('data-replay=""');
  expect((await get('/demo/checkout.html'))!.status).toBe(200);
  expect(await get('/demo/nope.html')).toBeUndefined();
  expect((await get('/demo/checkout.log.json'))!.headers.get('access-control-allow-origin')).toBe('*');
  expect((await get('/docs', 'POST'))!.status).toBe(405);
  const replay = (await get('/replay.js'))!;
  expect(replay.headers.get('content-type')).toContain('javascript');
  const replayJs = await replay.text();
  expect(replayJs).toContain("setAttribute('aria-label', 'Play the build')");
  expect(replayJs).toContain("setAttribute('aria-label', 'Pause')");
  // the script parses, and the docs page carries the player's parts
  expect(() => new Function(replayJs)).not.toThrow();
  for (const part of ['class="rtrack"', 'class="rlog"', 'aria-label="Play the build"', 'class="rlabel"']) expect(html).toContain(part);

  const sample = (await get('/docs/sample.html'))!;
  const body = await sample.text();
  const inline = /<script type="module">([\s\S]*?)<\/script>/.exec(body)![1];
  const hash = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(inline)))));
  expect(sample.headers.get('content-security-policy')).toContain(`'sha256-${hash}'`);
  expect(body).toContain("const base = 'https://example.org/demo/checkout'");
});

it('documents syntax that parses', async () => {
  const html = await (await get('/docs'))!.text();
  const block = /<b>checkout\.dgm<\/b><\/div><pre>([\s\S]*?)<\/pre>/.exec(html)![1].replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
  expect(parse(block).diagnostics.filter(d => d.severity === 'error')).toEqual([]);
});

it('documents the React package, and keeps serving its tarball for existing lockfiles', async () => {
  const { reactVersion } = await import('../src/guide.ts');
  const { readFileSync, existsSync } = await import('node:fs');
  expect(JSON.parse(readFileSync(new URL('../../react/package.json', import.meta.url), 'utf8')).version).toBe(reactVersion);
  expect(existsSync(new URL(`../public/scribex-react-${reactVersion}.tgz`, import.meta.url))).toBe(true);
  const html = await (await get('/docs'))!.text();
  expect(html).toContain('bun add scribex-react');
});
