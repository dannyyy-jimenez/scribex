// The self-hosting toolkit, with each diagram in its own in-memory SQLite database standing in for a Durable Object.
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { readFileSync } from 'node:fs';
import { apply, clone, parse, parseOps } from '@scribex/core';
import {
  Diagram, bearerUser, callScribexTool, createScribex, registerScribexTools, scribexRpc, scribexTools, type DiagramNamespace, type Sql,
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
  // callScribexTool still returns a tool result for a name this server does not expose.
  // scribexRpc (and the Worker) reports that same name as JSON-RPC -32602. See B-75.
  const bare = await callScribexTool('diagram_check', { source: 'a -> b' }, ctx);
  expect([bare.isError, textOf(bare)]).toEqual([true, "unknown tool 'diagram_check'"]);
  expect(await scribexRpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'diagram_check', arguments: { source: 'a -> b' } } }, ctx))
    .toEqual({ jsonrpc: '2.0', id: 4, error: { code: -32602, message: "unknown tool 'diagram_check'" } });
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
  expect(list.result.tools.length).toBe(9);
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

// ---------------- intents: diagram_plan over MCP ----------------

const intentSource = (f: string) => readFileSync(new URL(`../../../examples/intent/${f}.dgm`, import.meta.url), 'utf8');

it('diagram_plan over MCP: a spec and three task diagrams become two waves, and progress moves the ready list', async () => {
  const env = { DIAGRAMS: memoryNamespace(), SCRIBEX_TOKENS: `alice=${TOKEN_A},bob=${TOKEN_B}` };
  const scribex = createScribex<typeof env>({ diagrams: e => e.DIAGRAMS });
  let n = 0;
  const call = async (token: string, name: string, args: unknown) => {
    const res = await scribex.fetch(new Request('https://diagrams.example.com/mcp', {
      method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name, arguments: args } }),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    }), env);
    const { result } = await res!.json() as { result: { content: { text: string }[]; isError?: boolean } };
    return { text: result.content[0].text, isError: !!result.isError };
  };
  const tools = (await (await scribex.fetch(new Request('https://diagrams.example.com/mcp', {
    method: 'POST', body: '{"jsonrpc":"2.0","id":0,"method":"tools/list"}', headers: { authorization: `Bearer ${TOKEN_A}` },
  }), env))!.json()) as { result: { tools: { name: string; description: string }[] } };
  expect(tools.result.tools.find(t => t.name === 'diagram_plan')!.description).toMatch(/parallel agents/);
  expect(tools.result.tools.find(t => t.name === 'diagram_create')!.description).toContain('intent: CHK-42');

  // one agent writes the three task diagrams
  const ids: Record<string, string> = {};
  for (const f of ['spec', 'promo', 'gift', 'receipt']) {
    const made = await call(TOKEN_A, 'diagram_create', { source: intentSource(f) });
    expect(made.isError, made.text).toBe(false);
    ids[f] = /id: (\S+)/.exec(made.text)![1];
  }
  const all = Object.values(ids);
  const plan = await call(TOKEN_A, 'diagram_plan', { ids: all });
  expect(plan.isError, plan.text).toBe(false);
  expect(plan.text).toContain('intent: CHK-42\n3 tasks in 2 waves; up to 2 agents at once\nwave 1: gift, promo\nwave 2: receipt\nready now: gift, promo');
  expect(plan.text).toContain(`task receipt (diagram ${ids.receipt}): Itemise the receipt\n  covers: S5, S6\n  needs: promo, gift\n  owns: test/receipt.test.ts, src/receipt.ts\n  reads: src/promo.ts, src/gift.ts\n  check: pnpm test receipt`);

  // the plan map is Scribex source an agent can store and share
  const map = plan.text.split('plan map (diagram_create this source to share it):\n')[1];
  const stored = await call(TOKEN_A, 'diagram_create', { source: map });
  expect(stored.isError, stored.text).toBe(false);
  const svg = await (await scribex.fetch(new Request(/svg: (\S+)/.exec(stored.text)![1]), env))!.text();
  expect(svg).toContain('Wave 1 · 2 agents in parallel');

  // as checks pass, the next wave opens
  expect((await call(TOKEN_A, 'diagram_plan', { ids: all, done: ['promo'] })).text).toContain('ready now: gift\ndone: promo');
  expect((await call(TOKEN_A, 'diagram_plan', { ids: all, done: ['promo', 'gift'] })).text).toContain('ready now: receipt');
  const early = await call(TOKEN_A, 'diagram_plan', { ids: all, done: ['receipt'] });
  expect(early.isError).toBe(true);
  expect(early.text).toContain('done: receipt cannot be done before promo, which it needs');

  // a patch that makes promo wait for receipt closes a loop: the plan names it and refuses
  expect((await call(TOKEN_A, 'diagram_patch', { id: ids.promo, patch: 'needs: receipt' })).isError).toBe(false);
  const loop = await call(TOKEN_A, 'diagram_plan', { ids: all });
  expect(loop.isError).toBe(true);
  expect(loop.text).toMatch(/^this split is not safe to hand to parallel agents yet \(1 problem\):\n- cycle: (promo -> receipt -> promo|receipt -> promo -> receipt) /);
  expect((await call(TOKEN_A, 'diagram_patch', { id: ids.promo, patch: '- needs' })).isError).toBe(false);
  expect((await call(TOKEN_A, 'diagram_plan', { ids: all })).isError).toBe(false);

  // diagrams stay private: another user cannot plan with them
  expect(await call(TOKEN_B, 'diagram_plan', { ids: all })).toEqual({ text: `no diagram '${ids.spec}'`, isError: true });
});

it('diagram_plan rejects splits that would make agents collide, listing every problem', async () => {
  const ctx = { diagrams: memoryNamespace(), user: 'alice', baseUrl: 'https://x.test' };
  const plan = async (sources: string[], done?: string[]) => callScribexTool('diagram_plan', { sources, ...(done ? { done } : {}) }, ctx);
  const t = (key: string, more = '') => `intent: E-7\ntask: ${key}\ncheck: npm test ${key}\n${more}\nx: X`;

  const r = await plan([t('a', 'needs: ghost\nowns: src/shared.ts'), t('b', 'owns: src/shared.ts'), 'intent: E-7\ntask: c\nx: X', t('d', '', ).replace('E-7', 'E-8')]);
  expect(r.isError).toBe(true);
  expect(textOf(r).split('\n').slice(1)).toEqual(expect.arrayContaining([
    "- a: needs 'ghost', which is not a task in this intent",
    '- c: no check: (name the test that proves this task works on its own)',
    expect.stringMatching(/^- one plan, one intent: found E-7 \(a, b, c\) and E-8 \(d\)$/),
    '- a and b could both change src/shared.ts at the same time: give it to one task, or make one need the other',
  ]));
  expect(textOf(r)).toMatch(/\(4 problems\)/);

  // a task that reads what another changes must say so
  const hidden = await plan([intentSource('spec'), intentSource('promo'), intentSource('gift'), intentSource('receipt').replace('needs: promo, gift', 'needs: promo')]);
  expect(textOf(hidden)).toContain('- receipt uses src/gift.ts, which gift changes: add needs: gift to receipt');

  // one intent across three repositories: the same path in two repos is two files
  const cross = await plan([
    t('api', 'repo: api\nowns: src/orders.ts'),
    t('web', 'repo: web\nowns: src/orders.ts'),
    t('mobile', 'repo: mobile\nowns: src/orders.ts'),
    t('e2e', 'repo: web\nneeds: api, web, mobile\nowns: e2e/orders.spec.ts'),
  ]);
  expect(cross.isError, textOf(cross)).toBeFalsy();
  expect(textOf(cross)).toContain('4 tasks in 2 waves; up to 3 agents at once\nwave 1: api, mobile, web\nwave 2: e2e');
  expect(textOf(cross)).toContain('  api: api | api · 1 file · ready [api, highlight]');

  // syntax errors and bad arguments are reported, never thrown
  expect(textOf(await plan(['intent: E\ntask: a\ncheck: t\na ->']))).toMatch(/^source 1: line 4: error/);
  expect((await callScribexTool('diagram_plan', {}, ctx)).isError).toBe(true);
  expect((await callScribexTool('diagram_plan', { ids: 'abc' }, ctx)).isError).toBe(true);
  expect(textOf(await callScribexTool('diagram_plan', { ids: ['x'.repeat(20)] }, ctx))).toBe(`no diagram '${'x'.repeat(20)}'`);
});

it('diagram_plan works through an MCP SDK client with a tool prefix', async () => {
  const server = new McpServer({ name: 'my-server', version: '1.0.0' });
  registerScribexTools(server, z, { diagrams: memoryNamespace(), user: () => 'alice', baseUrl: 'https://mine.example.com', prefix: 'scribex_' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  const client = new Client({ name: 't', version: '1' });
  await client.connect(ct);
  const tool = (await client.listTools()).tools.find(t => t.name === 'scribex_diagram_plan')!;
  expect(tool.description).toContain('scribex_diagram_create');
  const ids: string[] = [];
  for (const f of ['spec', 'promo', 'gift', 'receipt']) {
    const r = await client.callTool({ name: 'scribex_diagram_create', arguments: { source: intentSource(f) } });
    ids.push(/id: (\S+)/.exec((r.content as { text: string }[])[0].text)![1]);
  }
  const r = await client.callTool({ name: 'scribex_diagram_plan', arguments: { ids, done: ['gift'] } });
  expect(r.isError).toBeFalsy();
  expect((r.content as { text: string }[])[0].text).toContain('wave 1: gift, promo\nwave 2: receipt\nready now: promo\ndone: gift');
  await client.close();
});

/** Patch lines a quality report offers: role edits, a direction change, a label split, and the capped-list comment. */
function suggestedPatch(text: string): string {
  return text.split('\n').filter(line => /^~ /.test(line) || /^direction: (down|right|up|left)$/.test(line) || /^# and \d+ more$/.test(line)).join('\n');
}

it('E-39: quality hints include a patch the real parser accepts, and applying it clears or improves the hint', async () => {
  const ctx = { diagrams: memoryNamespace(), user: 'alice', baseUrl: 'https://diagrams.example.com' };
  let chain = 'direction: right\n';
  for (let i = 0; i < 5; i++) chain += `n${i}: Step ${i}\n`;
  for (let i = 0; i < 4; i++) chain += `n${i} -> n${i + 1}\n`;
  const checked = textOf(await callScribexTool('diagram_check', { source: chain }, ctx));
  expect(checked).toContain('~ n0 [role=compute]');
  expect(checked).toContain('~ n1 [role=compute]');
  expect(checked).toContain('~ n2 [role=compute]');
  expect(checked).toContain('# and 2 more');
  expect(checked).toMatch(/^direction: down$/m);
  const patch = suggestedPatch(checked);
  const doc = parse(chain).doc;
  const parsed = parseOps(patch, 'patch', doc);
  expect(parsed.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  const next = clone(doc);
  expect(apply(next, parsed.ops)).toEqual([]);
  const made = textOf(await callScribexTool('diagram_create', { source: chain }, ctx));
  const id = /id: (\S+)/.exec(made)![1];
  const after = textOf(await callScribexTool('diagram_patch', { id, patch }, ctx));
  expect(after).not.toMatch(/no role/);
  expect(after).not.toMatch(/very wide|very tall/);

  // A tall chain is already on the better axis. Do not suggest the flip that makes it wider.
  let tall = 'direction: down\n';
  for (let i = 0; i < 12; i++) tall += `n${i}: Step ${i} [api]\n`;
  for (let i = 0; i < 11; i++) tall += `n${i} -> n${i + 1}\n`;
  const tallReport = textOf(await callScribexTool('diagram_check', { source: tall }, ctx));
  expect(tallReport).toMatch(/very tall/);
  expect(tallReport).not.toMatch(/^direction: /m);

  // Direction cannot help an over-wide word. The patch splits it so the title wraps.
  const word = 'A'.repeat(80);
  const wide = `direction: down\na: ${word}\nb: ${'B'.repeat(80)}\na -> b\n`;
  const wideReport = textOf(await callScribexTool('diagram_check', { source: wide }, ctx));
  const beforeAspect = Number(/aspect ([\d.]+)/.exec(wideReport)![1]);
  expect(beforeAspect).toBeGreaterThan(4);
  expect(wideReport).not.toMatch(/^direction: /m);
  const wrap = suggestedPatch(wideReport);
  expect(wrap).toMatch(/\|/);
  const wdoc = parse(wide).doc;
  const wparsed = parseOps(wrap, 'patch', wdoc);
  expect(wparsed.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  const wnext = clone(wdoc);
  expect(apply(wnext, wparsed.ops)).toEqual([]);
  const widened = textOf(await callScribexTool('diagram_create', { source: wide }, ctx));
  const wid = /id: (\S+)/.exec(widened)![1];
  const wrapped = textOf(await callScribexTool('diagram_patch', { id: wid, patch: wrap }, ctx));
  expect(wrapped).not.toMatch(/very wide|very tall/);
});

it('E-40: create and patch take ttl and say when the view link expires', async () => {
  const tools = scribexTools();
  const create = tools.find(t => t.name === 'diagram_create')!;
  const patchTool = tools.find(t => t.name === 'diagram_patch')!;
  expect(create.inputSchema.properties.ttl).toEqual({ type: 'number' });
  expect(patchTool.inputSchema.properties.ttl).toEqual({ type: 'number' });
  expect(create.description).toMatch(/expires in 1 hour unless ttl is set/);
  expect(create.description).toMatch(/diagram_share issues a permanent link/);
  expect(patchTool.description).toMatch(/expires in 1 hour unless ttl is set/);
  expect(create.description).toMatch(/diagram_create and diagram_patch view links expire in 1 hour/);

  const ctx = { diagrams: memoryNamespace(), user: 'alice', baseUrl: 'https://diagrams.example.com' };
  const made = textOf(await callScribexTool('diagram_create', { source: 'a: A\nb: B\na -> b' }, ctx));
  expect(made).toMatch(/expires: \S+ \(1 hour\)\. For a permanent link, or a longer one \(up to 30 days\), call diagram_share\./);
  const id = /id: (\S+)/.exec(made)![1];
  const exp = Number(/exp=(\d+)/.exec(made)![1]);
  const now = Math.floor(Date.now() / 1000);
  expect(exp).toBeGreaterThan(now + 3500);
  expect(exp).toBeLessThan(now + 3700);

  const two = textOf(await callScribexTool('diagram_patch', { id, patch: '+ c: C\n+ b -> c', ttl: 7200 }, ctx));
  expect(two).toMatch(/\(2 hours\)\. For a permanent link, or a longer one \(up to 30 days\), call diagram_share\./);
  const capped = textOf(await callScribexTool('diagram_create', { source: 'x -> y', ttl: 40 * 86400 }, ctx));
  expect(capped).toMatch(/\(30 days\)/);
  const capExp = Number(/exp=(\d+)/.exec(capped)![1]);
  expect(capExp).toBeGreaterThan(now + 29 * 86400);
  expect(capExp).toBeLessThan(now + 30 * 86400 + 5);

  for (const ttl of [0, -5]) {
    expect((await callScribexTool('diagram_create', { source: 'a -> b', ttl }, ctx)).isError, String(ttl)).toBe(true);
    expect((await callScribexTool('diagram_patch', { id, patch: '+ d: D', ttl }, ctx)).isError, String(ttl)).toBe(true);
  }
});

it('E-41: initialize echoes a supported protocol version and serves icons, including the toolkit default', async () => {
  const ctx = { diagrams: memoryNamespace(), user: 'alice', baseUrl: 'https://diagrams.example.com' };
  const icons = ['https://scribex.dev/icon-512.png', 'https://scribex.dev/icon.svg'];
  const init = (protocolVersion: string) => ({ jsonrpc: '2.0' as const, id: 1, method: 'initialize', params: { protocolVersion, capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  for (const version of ['2025-11-25', '2025-06-18', '2025-03-26']) {
    const res = await scribexRpc(init(version), ctx) as { result: { protocolVersion: string; capabilities: { tools: object }; serverInfo: { icons: { src: string; mimeType?: string }[]; websiteUrl: string }; instructions: string } };
    expect(res.result.protocolVersion, version).toBe(version);
    expect(res.result.serverInfo.icons.map(i => i.src)).toEqual(icons);
    expect(res.result.serverInfo.icons[0].mimeType).toBe('image/png');
    expect(res.result.serverInfo.icons[1].mimeType).toBe('image/svg+xml');
    expect(res.result.serverInfo.websiteUrl).toBe('https://scribex.dev');
    expect(res.result.capabilities).toEqual({ tools: {} });
    expect(res.result.instructions).toContain('diagram_patch');
  }
  const unknown = await scribexRpc(init('1999-01-01'), ctx) as { result: { protocolVersion: string; serverInfo: { icons: { src: string }[] } } };
  expect(unknown.result.protocolVersion).toBe('2025-11-25');
  expect(unknown.result.serverInfo.icons.map(i => i.src)).toEqual(icons);
  const omitted = await scribexRpc({ jsonrpc: '2.0', id: 1, method: 'initialize' }, ctx) as { result: { protocolVersion: string } };
  expect(omitted.result.protocolVersion).toBe('2025-11-25');

  const custom = await scribexRpc(init('2025-11-25'), ctx, { name: 'mine', version: '9', icons: [{ src: 'https://example.com/logo.png', mimeType: 'image/png' }] }) as { result: { serverInfo: { name: string; version: string; title?: string; icons: { src: string }[]; websiteUrl?: string } } };
  expect(custom.result.serverInfo.name).toBe('mine');
  expect(custom.result.serverInfo.version).toBe('9');
  expect(custom.result.serverInfo.icons).toEqual([{ src: 'https://example.com/logo.png', mimeType: 'image/png' }]);
  expect(custom.result.serverInfo.title).toBeUndefined();
  expect(custom.result.serverInfo.websiteUrl).toBeUndefined();
  const acme = await scribexRpc(init('2025-11-25'), ctx, { name: 'acme-diagrams', version: '1.0.0' }) as { result: { serverInfo: { name: string; title?: string; version: string; websiteUrl?: string; icons: { src: string }[] } } };
  expect(acme.result.serverInfo.name).toBe('acme-diagrams');
  expect(acme.result.serverInfo.version).toBe('1.0.0');
  expect(acme.result.serverInfo.icons.map(i => i.src)).toEqual(icons);
  expect(acme.result.serverInfo.title).toBeUndefined();
  expect(acme.result.serverInfo.websiteUrl).toBeUndefined();
  const kept = await scribexRpc(init('2025-06-18'), ctx, { name: 'mine', version: '9' }) as { result: { protocolVersion: string; serverInfo: { icons: { src: string }[] } } };
  expect(kept.result.protocolVersion).toBe('2025-06-18');
  expect(kept.result.serverInfo.icons.map(i => i.src)).toEqual(icons);

  const env = { DIAGRAMS: memoryNamespace() };
  const scribex = createScribex<typeof env>({ diagrams: e => e.DIAGRAMS });
  const post = (body: unknown) => scribex.fetch(new Request('http://localhost:8787/mcp', { method: 'POST', body: JSON.stringify(body) }), env);
  const opened = await (await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 't', version: '1' } } }))!.json() as { result: { protocolVersion: string; serverInfo: { icons: { src: string }[] }; capabilities: { tools: object } } };
  expect(opened.result.protocolVersion).toBe('2025-11-25');
  expect(opened.result.serverInfo.icons.map(i => i.src)).toEqual(icons);
  expect(opened.result.capabilities).toEqual({ tools: {} });
  const listed = await (await post({ jsonrpc: '2.0', id: 2, method: 'tools/list' }))!.json() as { result: { tools: { name: string; inputSchema: { properties: Record<string, unknown> } }[] } };
  expect(listed.result.tools.map(t => t.name)).toContain('diagram_check');
  expect(listed.result.tools.find(t => t.name === 'diagram_create')!.inputSchema.properties.ttl).toEqual({ type: 'number' });
  const called = await (await post({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'diagram_check', arguments: { source: 'a -> b' } } }))!.json() as { result: { content: { text: string }[] } };
  expect(called.result.content[0].text).toMatch(/^quality /);
});

it('B-59: rejects an unsupported MCP-Protocol-Version and batches on the versions that removed them', async () => {
  const env = { DIAGRAMS: memoryNamespace() };
  const scribex = createScribex<typeof env>({ diagrams: e => e.DIAGRAMS });
  const post = (body: unknown, version?: string) => scribex.fetch(new Request('http://localhost:8787/mcp', {
    method: 'POST',
    headers: version === undefined ? {} : { 'mcp-protocol-version': version },
    body: JSON.stringify(body),
  }), env);
  const list = { jsonrpc: '2.0', id: 2, method: 'tools/list' };
  const missing = await post(list);
  expect(missing?.status).toBe(200);
  for (const version of ['2025-11-25', '2025-06-18', '2025-03-26']) {
    const res = await post(list, version);
    expect(res?.status, version).toBe(200);
  }
  for (const version of ['1999-01-01', 'garbage']) {
    const res = await post(list, version);
    expect(res?.status, version).toBe(400);
    const body = await res!.json() as { error: { message: string } };
    expect(body.error.message).toMatch(/protocol version/i);
  }
  const batch = [{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', id: 2, method: 'tools/list' }];
  expect((await post(batch, '2025-11-25'))?.status).toBe(400);
  expect((await post(batch, '2025-06-18'))?.status).toBe(400);
  expect((await post(batch, '2025-03-26'))?.status).toBe(200);
  expect((await post(batch))?.status).toBe(200);
});

it('B-74: diagram_check rejects a non-boolean svg and still accepts omitted, true and false', async () => {
  const ctx = { diagrams: memoryNamespace(), user: 'alice', baseUrl: 'https://diagrams.example.com' };
  for (const svg of ['yes', 'true', 1]) {
    const r = await callScribexTool('diagram_check', { source: 'a -> b', svg }, ctx);
    expect(r.isError, JSON.stringify(svg)).toBe(true);
    expect(textOf(r)).toBe('error: svg must be a boolean');
    expect(textOf(r)).not.toMatch(/<svg|quality/);
  }
  const omitted = textOf(await callScribexTool('diagram_check', { source: 'a -> b' }, ctx));
  const off = textOf(await callScribexTool('diagram_check', { source: 'a -> b', svg: false }, ctx));
  expect(omitted).toMatch(/^quality /);
  expect(omitted).not.toMatch(/<svg/);
  expect(off).toBe(omitted);
  const on = textOf(await callScribexTool('diagram_check', { source: 'a -> b', svg: true }, ctx));
  expect(on.startsWith(omitted + '\n<svg')).toBe(true);

  const env = { DIAGRAMS: memoryNamespace() };
  const scribex = createScribex<typeof env>({ diagrams: e => e.DIAGRAMS });
  const post = (svg: unknown) => scribex.fetch(new Request('http://localhost:8787/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'diagram_check', arguments: { source: 'a -> b', svg } } }),
  }), env);
  const bad = await (await post('yes'))!.json() as { result: { content: { text: string }[]; isError?: boolean }; error?: unknown };
  expect(bad.error).toBeUndefined();
  expect(bad.result.isError).toBe(true);
  expect(bad.result.content[0].text).toBe('error: svg must be a boolean');
  const kept = await (await post(false))!.json() as { result: { content: { text: string }[]; isError?: boolean } };
  expect(kept.result.isError).toBeUndefined();
  expect(kept.result.content[0].text).toBe(omitted);
});

it('B-75: an unknown tool is a JSON-RPC -32602 error; bad arguments stay tool results', async () => {
  const diagrams = memoryNamespace();
  const ctx = { diagrams, user: 'alice', baseUrl: 'https://diagrams.example.com' };
  const nope = await scribexRpc({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'nope', arguments: {} } }, ctx);
  expect(nope).toEqual({ jsonrpc: '2.0', id: 8, error: { code: -32602, message: "unknown tool 'nope'" } });
  const prefixed = { ...ctx, prefix: 'scribex_' };
  expect(await scribexRpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'scribex_nope' } }, prefixed))
    .toEqual({ jsonrpc: '2.0', id: 1, error: { code: -32602, message: "unknown tool 'scribex_nope'" } });
  const real = await scribexRpc({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'scribex_diagram_check', arguments: { source: 'a -> b' } } }, prefixed) as { result: { content: { text: string }[]; isError?: boolean }; error?: unknown };
  expect(real.error).toBeUndefined();
  expect(real.result.isError).toBeUndefined();
  expect(real.result.content[0].text).toMatch(/^quality /);

  const bad = await scribexRpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'diagram_check', arguments: { source: 1 } } }, ctx) as { result: { content: { text: string }[]; isError?: boolean }; error?: unknown };
  expect(bad.error).toBeUndefined();
  expect(bad.result).toEqual({ content: [{ type: 'text', text: 'error: source must be a string' }], isError: true });
  const missing = await scribexRpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'diagram_read', arguments: { id: 'x'.repeat(20) } } }, ctx) as { result: { content: { text: string }[]; isError?: boolean }; error?: unknown };
  expect(missing.error).toBeUndefined();
  expect(missing.result.isError).toBe(true);
  expect(missing.result.content[0].text).toBe(`no diagram '${'x'.repeat(20)}'`);

  const env = { DIAGRAMS: diagrams };
  const scribex = createScribex<typeof env>({ diagrams: e => e.DIAGRAMS });
  const res = await scribex.fetch(new Request('http://localhost:8787/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'nope', arguments: {} } }),
  }), env);
  expect(res!.status).toBe(200);
  expect(await res!.json()).toEqual({ jsonrpc: '2.0', id: 8, error: { code: -32602, message: "unknown tool 'nope'" } });
});

it('B-82: diagram_query rejects op together with queries, and a non-number depth inside a batch', async () => {
  const ctx = { diagrams: memoryNamespace(), user: 'alice', baseUrl: 'https://diagrams.example.com' };
  const made = textOf(await callScribexTool('diagram_create', { source: 'users: Users\napi: API\npg: Postgres\nusers -> api\napi -> pg\n' }, ctx));
  const id = /id: (\S+)/.exec(made)![1];
  const both = await callScribexTool('diagram_query', { id, op: 'impact', nodes: ['users'], queries: [{ op: 'impact', nodes: ['pg'] }] }, ctx);
  expect(both.isError).toBe(true);
  expect(textOf(both)).toBe('pass either op or queries, not both');
  expect(textOf(both)).not.toContain('## 1');
  const depth = await callScribexTool('diagram_query', { id, op: 'impact', nodes: ['pg'], depth: '2' }, ctx);
  expect(depth.isError).toBe(true);
  expect(textOf(depth)).toBe('error: depth must be a number');
  const batch = textOf(await callScribexTool('diagram_query', { id, queries: [{ op: 'impact', nodes: ['pg'], depth: '2' }, { op: 'cycles' }] }, ctx));
  expect(batch).toContain('## 1. impact pg depth 2\nerror: depth must be a number');
  expect(batch).toContain('## 2. cycles\ncycles: none');
  const one = textOf(await callScribexTool('diagram_query', { id, op: 'impact', nodes: ['pg'], depth: 1 }, ctx));
  expect(one).toMatch(/impact pg within 1 hop/);
});

it('E-66: declared input schema types are enforced', async () => {
  const ctx = { diagrams: memoryNamespace(), user: 'alice', baseUrl: 'https://diagrams.example.com' };
  const sample = (type: string): unknown => type === 'string' ? 'ok' : type === 'number' ? 1 : type === 'boolean' ? false : ['ok'];
  const wrong = (type: string): unknown => type === 'string' ? 1 : type === 'number' ? '1' : type === 'boolean' ? 'yes' : 'ok';
  for (const tool of scribexTools()) {
    const props = tool.inputSchema.properties as Record<string, { type: string }>;
    for (const [key, schema] of Object.entries(props)) {
      const args: Record<string, unknown> = {};
      for (const req of tool.inputSchema.required ?? []) args[req] = sample(props[req].type);
      args[key] = wrong(schema.type);
      const r = await callScribexTool(tool.name, args, ctx);
      const phrase = schema.type === 'array' ? `${key} must be a list of strings` : `${key} must be a ${schema.type}`;
      expect(r.isError, `${tool.name}.${key}`).toBe(true);
      expect(textOf(r), `${tool.name}.${key}`).toBe(`error: ${phrase}`);
    }
  }
});
