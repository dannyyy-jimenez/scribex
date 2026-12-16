import { expect, it } from 'vitest';
import worker from '../src/worker.ts';

const env = {} as never;
const hit = (url: string, init?: RequestInit) => worker.fetch(new Request(url, init), env);

it('redirects public http to the same path and query on https (B-77)', async () => {
  const home = await hit('http://scribex.dev/');
  expect(home.status).toBe(308);
  expect(home.headers.get('location')).toBe('https://scribex.dev/');
  expect(home.headers.get('strict-transport-security')).toBeNull();

  const docs = await hit('http://www.scribex.dev/docs?x=1&theme=dark');
  expect(docs.status).toBe(308);
  expect(docs.headers.get('location')).toBe('https://www.scribex.dev/docs?x=1&theme=dark');

  const share = await hit('http://scribex.dev/d/abcdef0123456789.html?k=sekret&theme=dark');
  expect(share.status).toBe(308);
  expect(share.headers.get('location')).toBe('https://scribex.dev/d/abcdef0123456789.html?k=sekret&theme=dark');

  const asset = await hit('http://scribex.dev/examples/heat.svg');
  expect(asset.status).toBe(308);
  expect(asset.headers.get('location')).toBe('https://scribex.dev/examples/heat.svg');

  const mcp = await hit('http://scribex.dev/mcp?x=1', {
    method: 'POST',
    body: '{"jsonrpc":"2.0","id":1,"method":"ping"}',
    headers: { 'content-type': 'application/json' },
  });
  expect(mcp.status).toBe(308);
  expect(mcp.headers.get('location')).toBe('https://scribex.dev/mcp?x=1');
});

it('does not redirect wrangler dev, which rewrites the host but connects from loopback (B-77)', async () => {
  const res = await hit('http://scribex.dev/', { headers: { 'cf-connecting-ip': '127.0.0.1' } });
  expect(res.status).toBe(200);
  expect(res.headers.get('location')).toBeNull();
  expect(res.headers.get('strict-transport-security')).toBeNull();
  const v6 = await hit('http://scribex.dev/docs', { headers: { 'cf-connecting-ip': '::1' } });
  expect(v6.status).toBe(200);
  const mapped = await hit('http://www.scribex.dev/', { headers: { 'cf-connecting-ip': '::ffff:127.0.0.1' } });
  expect(mapped.status).toBe(200);
  const remote = await hit('http://scribex.dev/docs?x=1', { headers: { 'cf-connecting-ip': '8.8.8.8' } });
  expect(remote.status).toBe(308);
  expect(remote.headers.get('location')).toBe('https://scribex.dev/docs?x=1');
});

it('leaves localhost and other local dev hosts on http (B-77)', async () => {
  for (const url of ['http://localhost:8787/', 'http://127.0.0.1:8787/docs', 'http://[::1]/docs', 'http://app.localhost/docs']) {
    const res = await hit(url);
    expect(res.status, url).not.toBe(308);
    expect(res.headers.get('location'), url).toBeNull();
    expect(res.headers.get('strict-transport-security'), url).toBeNull();
    expect(res.status, url).toBe(200);
  }
  const mcp = await hit('http://localhost:8787/mcp', {
    method: 'POST',
    body: '{"jsonrpc":"2.0","id":1,"method":"ping"}',
    headers: { 'content-type': 'application/json' },
  });
  expect(mcp.status).toBe(200);
  expect(mcp.headers.get('strict-transport-security')).toBeNull();
  expect(await mcp.json()).toMatchObject({ jsonrpc: '2.0', id: 1, result: {} });
});

it('adds HSTS on https and still serves pages, assets, share links and MCP (B-77)', async () => {
  const hsts = 'max-age=31536000';
  const home = await hit('https://scribex.dev/');
  expect(home.status).toBe(200);
  expect(home.headers.get('strict-transport-security')).toBe(hsts);
  expect(home.headers.get('content-type')).toContain('text/html');
  expect(await home.text()).toContain('Scribex');

  const docs = await hit('https://scribex.dev/docs');
  expect(docs.status).toBe(200);
  expect(docs.headers.get('strict-transport-security')).toBe(hsts);
  expect(docs.headers.get('content-security-policy')).toContain("default-src 'none'");

  const share = await hit('https://scribex.dev/d/abcdef0123456789.html?k=sekret');
  expect(share.status).toBe(200);
  expect(share.headers.get('strict-transport-security')).toBe(hsts);
  expect(share.headers.get('content-type')).toContain('text/html');

  const asset = await hit('https://scribex.dev/examples/heat.svg');
  expect(asset.status).toBe(200);
  expect(asset.headers.get('strict-transport-security')).toBe(hsts);
  expect(asset.headers.get('content-type')).toContain('image/svg+xml');
  expect(await asset.text()).toContain('<svg');

  const mcp = await hit('https://scribex.dev/mcp', {
    method: 'POST',
    body: '{"jsonrpc":"2.0","id":1,"method":"ping"}',
    headers: { 'content-type': 'application/json' },
  });
  expect(mcp.status).not.toBe(308);
  expect(mcp.headers.get('strict-transport-security')).toBe(hsts);

  const localHttps = await hit('https://localhost:8787/');
  expect(localHttps.status).toBe(200);
  expect(localHttps.headers.get('location')).toBeNull();
  expect(localHttps.headers.get('strict-transport-security')).toBe(hsts);
});
