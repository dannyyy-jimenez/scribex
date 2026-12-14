// The self-hosting toolkit, with each diagram in its own in-memory SQLite database standing in for a Durable Object.
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  Diagram, bearerUser, callScribexTool, createScribex, registerScribexTools, scribexTools, type DiagramNamespace, type Sql,
} from '../src/toolkit.ts';

/** a Durable Object namespace in memory: one SQLite database per diagram name */
function memoryNamespace(): DiagramNamespace {
  const all = new Map<string, Diagram>();
  return {
    idFromName: (name: string) => name,
    get(id: string) {
      if (!all.has(id)) {
        const db = new DatabaseSync(':memory:');
        // like Durable Object storage, exec runs the statement at once
        const sql: Sql = { exec: (q, ...b) => { const rows = db.prepare(q).all(...(b as never[])) as Record<string, unknown>[]; return { toArray: () => rows }; } };
        all.set(id, new Diagram(sql, id));
      }
      return all.get(id);
    },
  };
}

const textOf = (r: { content: { text: string }[] }) => r.content[0].text;
const TOKEN_A = 'a'.repeat(40), TOKEN_B = 'b'.repeat(40);

it('tools create, patch, read and share diagrams in the given namespace, private to their creator', async () => {
  const diagrams = memoryNamespace();
  const alice = { diagrams, user: 'alice', baseUrl: 'https://diagrams.example.com/' };
  const made = textOf(await callScribexTool('diagram_create', { source: 'api: API\ndb: DB\napi -> db', title: 'Shop' }, alice));
  const id = /id: (\S+)/.exec(made)![1];
  expect(made).toMatch(new RegExp(`view and replay \\(anyone with this link\\): https://diagrams\\.example\\.com/d/${id}\\.html\\?exp=\\d+&sig=`));
  expect(textOf(await callScribexTool('diagram_patch', { id, patch: '+ cache: Cache\n+ api -> cache' }, alice))).toContain('applied:');
  expect(textOf(await callScribexTool('diagram_read', { id, view: 'full' }, alice))).toContain('cache');
  const bob = { ...alice, user: 'bob' };
  for (const name of ['diagram_read', 'diagram_patch', 'diagram_share', 'diagram_history']) {
    const r = await callScribexTool(name, { id, patch: '+ x' }, bob);
    expect([r.isError, textOf(r)]).toEqual([true, `no diagram '${id}'`]);
  }
  const link = textOf(await callScribexTool('diagram_share', { id, action: 'link' }, alice));
  expect(link).toContain(`https://diagrams.example.com/d/${id}.svg?k=`);
});

it('a prefix renames the tools and their cross-references', async () => {
  const tools = scribexTools({ prefix: 'scribex_' });
  expect(tools.map(t => t.name)).toContain('scribex_diagram_patch');
  expect(tools.every(t => !/(^|[^_])diagram_(patch|query|read)\b/.test(t.description.replace(/scribex_diagram_/g, '')))).toBe(true);
  const ctx = { diagrams: memoryNamespace(), user: 'u', baseUrl: 'https://x.test', prefix: 'scribex_' };
  expect(textOf(await callScribexTool('scribex_diagram_check', { source: 'a -> b' }, ctx))).toContain('quality');
  expect((await callScribexTool('diagram_check', { source: 'a -> b' }, ctx)).isError).toBe(true);
});

it('bearerUser matches name=token pairs and ignores short tokens', () => {
  const req = (t?: string) => new Request('https://x.test/mcp', { headers: t ? { authorization: `Bearer ${t}` } : {} });
  expect(bearerUser(req(TOKEN_A), `alice=${TOKEN_A},bob=${TOKEN_B}`)).toBe('alice');
  expect(bearerUser(req(TOKEN_B), `alice=${TOKEN_A},bob=${TOKEN_B}`)).toBe('bob');
  expect(bearerUser(req('nope'), `alice=${TOKEN_A}`)).toBe(null);
  expect(bearerUser(req(), `alice=short`)).toBe('unconfigured');
});

it('createScribex serves MCP, share links and the viewer under a base path on your own origin', async () => {
  const env = { DIAGRAMS: memoryNamespace(), SCRIBEX_TOKENS: `alice=${TOKEN_A},bob=${TOKEN_B}` };
  const scribex = createScribex<typeof env>({ diagrams: e => e.DIAGRAMS, basePath: '/scribex' });
  const origin = 'https://diagrams.example.com';
  const rpc = async (token: string | null, body: unknown) => scribex.fetch(new Request(`${origin}/scribex/mcp`, {
    method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  }), env);

  expect(await scribex.fetch(new Request(`${origin}/other`), env)).toBe(null);
  expect((await rpc(null, { jsonrpc: '2.0', id: 1, method: 'ping' }))!.status).toBe(401);
  const list = await (await rpc(TOKEN_A, { jsonrpc: '2.0', id: 1, method: 'tools/list' }))!.json();
  expect(list.result.tools.length).toBe(8);
  const made = await (await rpc(TOKEN_A, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'diagram_create', arguments: { source: 'a -> b' } } }))!.json();
  const text: string = made.result.content[0].text;
  const id = /id: (\S+)/.exec(text)![1];
  const html = /view and replay \(anyone with this link\): (\S+)/.exec(text)![1];
  expect(html.startsWith(`${origin}/scribex/d/${id}.html?exp=`)).toBe(true);

  const get = (u: string, h: Record<string, string> = {}) => scribex.fetch(new Request(u, { headers: h }), env);
  const svg = (await get(html.replace('.html', '.svg')))!;
  expect([svg.status, svg.headers.get('content-type'), svg.headers.get('referrer-policy')]).toEqual([200, 'image/svg+xml; charset=utf-8', 'no-referrer']);
  expect((await get(html.replace('.html', '.log.json')))!.status).toBe(200);

  // a patch result links to the new version, with what it changed highlighted
  const patched = await (await rpc(TOKEN_A, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'diagram_patch', arguments: { id, patch: '+ c: Cache\n+ a -> c' } } }))!.json();
  const ptext: string = patched.result.content[0].text;
  expect(ptext).toMatch(new RegExp(`view and replay \\(anyone with this link, until \\S+\\): ${origin}/scribex/d/${id}\\.html\\?exp=`));
  const changed = /svg \(this change highlighted\): (\S+)/.exec(ptext)![1];
  expect(changed).toMatch(/&compare=1$/);
  const hsvg = await (await get(changed))!.text();
  expect(hsvg).toMatch(/class="mk added"[^]*>Cache<\/text>/);
  expect(hsvg).toMatch(/class="[^"]*\bhl\b/);
  expect(await (await get(changed.replace('&compare=1', '')))!.text()).not.toContain('class="mk added"');
  expect((await get(`${origin}/scribex/d/${id}.svg`))!.status).toBe(404);
  expect((await get(`${origin}/scribex/d/${id}.svg`, { authorization: `Bearer ${TOKEN_A}` }))!.status).toBe(200);
  expect((await get(`${origin}/scribex/d/${id}.svg`, { authorization: `Bearer ${TOKEN_B}` }))!.status).toBe(404);

  const page = (await get(html))!;
  const body = await page.text();
  expect(page.headers.get('content-security-policy')).toContain("connect-src 'self'");
  expect(body).toContain('data-replay=""');
  expect(body).toContain('src="/scribex/replay.js"');
  expect((await get(`${origin}/scribex/replay.js`))!.headers.get('content-type')).toContain('javascript');
});

it('rejects a bad ttl, a syntax error on create, a no-op patch, bad arguments, and a null JSON-RPC body', async () => {
  const diagrams = memoryNamespace();
  const ctx = { diagrams, user: 'alice', baseUrl: 'https://diagrams.example.com' };
  const made = textOf(await callScribexTool('diagram_create', { source: 'a: A\nb: B\na -> b' }, ctx));
  const id = /id: (\S+)/.exec(made)![1];
  for (const ttl of [-5, 'abc', '1h', 0]) {
    const r = await callScribexTool('diagram_share', { id, ttl }, ctx);
    expect(r.isError, String(ttl)).toBe(true);
    expect(textOf(r)).toMatch(/ttl/);
    expect(textOf(r)).not.toMatch(/\?k=/);
  }
  const broken = await callScribexTool('diagram_create', { source: 'a ->\n}\ngroup g {\nfoo [bar' }, ctx);
  expect(broken.isError).toBe(true);
  expect(textOf(broken)).toMatch(/line \d+:/);
  const checked = await callScribexTool('diagram_check', { source: 'a ->\n' }, ctx);
  expect(checked.isError).toBe(true);
  const historyBefore = textOf(await callScribexTool('diagram_history', { id }, ctx));
  const noop = textOf(await callScribexTool('diagram_patch', { id, patch: '' }, ctx));
  expect(noop).toMatch(/no change/);
  expect(textOf(await callScribexTool('diagram_history', { id }, ctx))).toBe(historyBefore);
  const ghost = await callScribexTool('diagram_patch', { id, patch: '- ghost' }, ctx);
  expect(textOf(ghost)).toMatch(/no change|no node/);
  expect(textOf(await callScribexTool('diagram_history', { id }, ctx))).toBe(historyBefore);
  expect((await callScribexTool('diagram_create', {}, ctx)).isError).toBe(true);
  expect((await callScribexTool('diagram_create', { source: { a: 1 } }, ctx)).isError).toBe(true);
  expect(textOf(await callScribexTool('diagram_create', { source: { a: 1 } }, ctx))).not.toContain('[object Object]');
  expect((await callScribexTool('diagram_patch', { id }, ctx)).isError).toBe(true);
  expect((await callScribexTool('diagram_at', { id, key: 'no-such-key' }, ctx)).isError).toBe(true);
  expect((await callScribexTool('diagram_history', { id, limit: 'abc' }, ctx)).isError).toBe(true);
  expect(textOf(await callScribexTool('diagram_history', { id, limit: 'abc' }, ctx))).not.toMatch(/SQLITE/);
  expect((await callScribexTool('diagram_history', { id, limit: -1 }, ctx)).isError).toBe(true);
  expect((await callScribexTool('diagram_read', { id, view: 'banana' }, ctx)).isError).toBe(true);
  const emptyNear = await callScribexTool('diagram_read', { id, view: 'neighborhood' }, ctx);
  expect(emptyNear.isError).toBe(true);
  expect((await callScribexTool('diagram_read', { id, view: 'neighborhood', around: ['missing'] }, ctx)).isError).toBe(true);

  const env = { DIAGRAMS: diagrams, SCRIBEX_TOKENS: `alice=${TOKEN_A}` };
  const scribex = createScribex<typeof env>({ diagrams: e => e.DIAGRAMS });
  const post = (body: string) => scribex.fetch(new Request('https://diagrams.example.com/mcp', {
    method: 'POST', body, headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN_A}` },
  }), env);
  for (const body of ['null', '[null]']) {
    const res = await post(body);
    expect(res!.status, body).not.toBe(500);
    const json = await res!.json() as { error?: { code: number }; [k: number]: { error?: { code: number } } } | { error?: { code: number } }[];
    const code = Array.isArray(json) ? json[0].error?.code : json.error?.code;
    expect(code, body).toBe(-32600);
  }
});

it('without tokens, createScribex only answers on localhost', async () => {
  const env = { DIAGRAMS: memoryNamespace() };
  const scribex = createScribex<typeof env>({ diagrams: e => e.DIAGRAMS });
  const ping = (origin: string) => scribex.fetch(new Request(`${origin}/mcp`, { method: 'POST', body: '{"jsonrpc":"2.0","id":1,"method":"ping"}' }), env);
  expect((await ping('https://diagrams.example.com'))!.status).toBe(503);
  expect((await ping('http://localhost:8787'))!.status).toBe(200);
});

it('registerScribexTools adds working tools to an existing McpServer', async () => {
  const server = new McpServer({ name: 'my-server', version: '1.0.0' });
  server.registerTool('hello', { description: 'existing tool' }, async () => ({ content: [{ type: 'text', text: 'hi' }] }));
  registerScribexTools(server, z, { diagrams: memoryNamespace(), user: () => 'alice', baseUrl: 'https://mine.example.com', prefix: 'scribex_' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  const client = new Client({ name: 't', version: '1' });
  await client.connect(ct);
  const names = (await client.listTools()).tools.map(t => t.name);
  expect(names).toContain('hello');
  expect(names).toContain('scribex_diagram_create');
  const read = (await client.listTools()).tools.find(t => t.name === 'scribex_diagram_read')!;
  expect(read.inputSchema.required).toEqual(['id']);
  const r = await client.callTool({ name: 'scribex_diagram_create', arguments: { source: 'web -> api' } });
  expect((r.content as { text: string }[])[0].text).toContain('https://mine.example.com/d/');
  const bad = await client.callTool({ name: 'scribex_diagram_read', arguments: {} });
  expect(bad.isError).toBe(true);
  await client.close();
});
