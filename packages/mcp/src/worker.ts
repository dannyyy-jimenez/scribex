import { galleryImage } from './gallery.ts';
import { landing, benchmarkDoc, sitePage } from './landing.ts';
import { DurableObject } from 'cloudflare:workers';
import {
  HLC, apply, commit, diffText, emptyDoc, parse, parseOps, print, replay, versionOf,
  type Commit, type Doc, type Op,
} from '@scribex/core';
import { caption, layout, membershipOf, quality, readingHints, type Scene } from '@scribex/layout';
import { renderSvg } from '@scribex/render-svg';
import { toExcalidraw } from '@scribex/excalidraw';
import { readDiagram, queryDiagram } from './read.ts';
import { TOOLS } from './tools.ts';

export interface Env {
  DIAGRAM: DurableObjectNamespace<DiagramDO>;
  /**
   * Who may use /mcp: `name=token` pairs, comma separated (`wrangler secret put DGM_TOKENS`). Each diagram belongs to
   * the name that created it; other names cannot see it. Tokens shorter than 32 characters are ignored.
   */
  DGM_TOKENS?: string;
  /** single-user shorthand for `DGM_TOKENS=owner=<token>` */
  DGM_TOKEN?: string;
  /** Cloudflare rate limiters (wrangler.jsonc `ratelimits`): every request per IP, failed logins per IP, calls per user */
  RL_IP?: RateLimit;
  RL_AUTH_FAIL?: RateLimit;
  RL_USER?: RateLimit;
  /**
   * `"off"` turns token checks off (wrangler.jsonc `vars`): callers without a valid token all act as the shared user
   * `public`, who owns every diagram created anonymously. A valid token still selects its own user. For benchmarks only.
   */
  DGM_AUTH?: string;
}

/** largest /mcp request body accepted (a diagram source is a few KB; 1,000 nodes is about 60 KB) */
const MAX_BODY = 512 * 1024;

/** Cloudflare rate limit check; a limiter outage lets the request through rather than taking the service down */
async function allowed(lim: RateLimit | undefined, key: string): Promise<boolean> {
  if (!lim) return true;
  try { return (await lim.limit({ key })).success; } catch { return true; }
}
const tooMany = () => new Response('rate limit exceeded', { status: 429, headers: { 'retry-after': '60' } });

const MIN_TOKEN = 32;
/** 128 random bits, base64url (22 chars) */
export function secret(bytes = 16): string {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * The caller's name, from `Authorization: Bearer <token>`. Every configured token is compared (in constant time) so
 * timing does not reveal which one matched. With no tokens configured the server only answers on localhost.
 */
export function principal(req: Request, env: Env): string | null | 'unconfigured' {
  const pairs: [string, string][] = [];
  for (const part of (env.DGM_TOKENS ?? '').split(',')) {
    const i = part.indexOf('=');
    if (i > 0) pairs.push([part.slice(0, i).trim(), part.slice(i + 1).trim()]);
  }
  if (env.DGM_TOKEN) pairs.push(['owner', env.DGM_TOKEN.trim()]);
  const usable = pairs.filter(([n, t]) => /^[\w.@-]{1,64}$/.test(n) && t.length >= MIN_TOKEN);
  if (env.DGM_AUTH === 'off') {
    const got = req.headers.get('authorization') ?? '';
    let who: string | null = null;
    for (const [n, t] of usable) if (same(got, `Bearer ${t}`) && who === null) who = n;
    return who ?? 'public';
  }
  if (!usable.length) {
    const host = new URL(req.url).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' ? 'local' : 'unconfigured';
  }
  const got = req.headers.get('authorization') ?? '';
  let who: string | null = null;
  for (const [n, t] of usable) if (same(got, `Bearer ${t}`) && who === null) who = n;
  return who;
}

/** constant-time string compare */
function same(a: string, b: string): boolean {
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

const VERSION = '0.0.1';
const PROTOCOL = '2025-06-18';

function report(doc: Doc, scene: Scene): string {
  const q = quality(scene, membershipOf(doc));
  const issues = readingHints(doc, scene);
  if (q.nodeOverlaps) issues.push(`${q.nodeOverlaps} node overlaps`);
  if (q.edgeThroughNode) issues.push(`${q.edgeThroughNode} edges through nodes`);
  if (q.labelOverlaps) issues.push(`${q.labelOverlaps} label overlaps`);
  if (q.groupViolations) issues.push(`${q.groupViolations} group overlaps`);
  if (q.crossings > q.edges / 4) issues.push(`${q.crossings} crossings: consider direction: right, or splitting the diagram`);
  if (q.aspect > 4) issues.push(`aspect ${q.aspect}: very ${scene.width > scene.height ? 'wide' : 'tall'}; try direction: ${scene.width > scene.height ? 'down' : 'right'}`);
  return `quality ${q.score}/100 · ${q.nodes} nodes · ${q.edges} edges · ${q.crossings} crossings · ${scene.width}×${scene.height}px${issues.length ? '\nissues: ' + issues.join('; ') : ''}`;
}

/** One Durable Object per diagram: single writer, ordered commit log in SQLite, cached head + last scene. */
export class DiagramDO extends DurableObject<Env> {
  private sql: SqlStorage;
  private head: Doc | null = null;
  private scene: Scene | null = null;
  private clock = new HLC('mcp');

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS commits (key TEXT PRIMARY KEY, parent TEXT, version TEXT, ops TEXT, msg TEXT)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)`);
    // the scene as drawn after each commit, so history replays exactly what people saw (layout is seeded by the
    // previous scene, so re-laying out an old version from scratch could differ)
    this.sql.exec(`CREATE TABLE IF NOT EXISTS scenes (key TEXT PRIMARY KEY, scene TEXT)`);
  }

  private commits(until?: string): Commit[] {
    const rows = until
      ? this.sql.exec(`SELECT * FROM commits WHERE key <= ? ORDER BY key`, until).toArray()
      : this.sql.exec(`SELECT * FROM commits ORDER BY key`).toArray();
    return rows.map(r => ({ key: r.key as string, parent: r.parent as string, version: r.version as string, ops: JSON.parse(r.ops as string), msg: (r.msg as string) || undefined }));
  }

  private load(): Doc {
    if (!this.head) {
      const log = this.commits();
      this.head = replay(log);
      if (log.length) this.clock.observe(log[log.length - 1].key);
      const s = this.sql.exec(`SELECT v FROM kv WHERE k = 'scene'`).toArray()[0];
      this.scene = s ? JSON.parse(s.v as string) : null;
    }
    return this.head;
  }

  private write(ops: Op[], msg?: string) {
    const doc = this.load();
    const r = commit(doc, ops, this.clock, msg);
    // Validate chart data and compute the next scene before persisting a revision.
    const next = layout(r.doc, this.scene ? { prev: this.scene } : {});
    this.sql.exec(`INSERT INTO commits VALUES (?, ?, ?, ?, ?)`, r.commit.key, r.commit.parent, r.commit.version, JSON.stringify(r.commit.ops), msg ?? null);
    this.head = r.doc;
    // stable layout: seed ordering from the previous scene so small edits don't reshuffle
    this.scene = next;
    const json = JSON.stringify(this.scene);
    this.sql.exec(`INSERT OR REPLACE INTO kv VALUES ('scene', ?)`, json);
    this.sql.exec(`INSERT OR REPLACE INTO scenes VALUES (?, ?)`, r.commit.key, json);
    return r;
  }

  exists(): boolean { return this.sql.exec(`SELECT 1 FROM commits LIMIT 1`).toArray().length > 0; }

  private kv(k: string): string | undefined { return this.sql.exec(`SELECT v FROM kv WHERE k = ?`, k).toArray()[0]?.v as string | undefined; }
  private setKv(k: string, v: string) { this.sql.exec(`INSERT OR REPLACE INTO kv VALUES (?, ?)`, k, v); }

  /** true only for the name that created the diagram; a missing diagram and someone else's look the same */
  owns(who: string): boolean { return this.exists() && this.kv('owner') === who; }

  /**
   * Read-only view links. `link` returns the permanent link (anyone holding it can view), `rotate` replaces the keys
   * so every earlier link (permanent and signed) stops working, `revoke` turns links off until the next rotate.
   * `ttl` (seconds) returns a signed link that expires instead of the permanent one.
   */
  async share(action: string, ttl?: number): Promise<{ key?: string; exp?: number; sig?: string; revoked?: boolean }> {
    if (action === 'rotate') this.newKeys();
    if (action === 'revoke') { this.sql.exec(`DELETE FROM kv WHERE k IN ('readkey', 'signkey')`); return { revoked: true }; }
    const key = this.kv('readkey'), sk = this.kv('signkey');
    if (!key || !sk) return { revoked: true };
    if (ttl && ttl > 0) {
      const exp = Math.floor(Date.now() / 1000) + Math.min(Math.floor(ttl), 30 * 86400);
      return { exp, sig: await hmac(sk, `${this.ctx.id.toString()}|${exp}`) };
    }
    return { key };
  }

  private newKeys() { this.setKv('readkey', secret()); this.setKv('signkey', secret(32)); }

  /** may this read-only request see the diagram? (permanent key, or an unexpired signature) */
  private async readable(q: { k?: string; exp?: string; sig?: string }): Promise<boolean> {
    const key = this.kv('readkey'), sk = this.kv('signkey');
    if (!key || !sk || !this.exists()) return false;
    if (q.k) return same(q.k, key);
    const exp = Number(q.exp);
    if (!q.sig || !Number.isInteger(exp) || exp < Date.now() / 1000) return false;
    return same(q.sig, await hmac(sk, `${this.ctx.id.toString()}|${exp}`));
  }

  /** everything the public endpoints serve, after the capability check; null means 404 */
  async view(kind: string, q: { k?: string; exp?: string; sig?: string; who?: string }, theme?: string, at?: string, compare = false): Promise<string | null> {
    if (!(q.who ? this.owns(q.who) : await this.readable(q))) return null;
    if (kind === 'svg') return this.svg(theme, at);
    if (kind === 'excalidraw') return this.excalidraw(theme, at);
    if (kind === 'scene.json') return JSON.stringify(compare ? this.compared(at) : this.sceneAt(at));
    if (kind === 'log.json') return JSON.stringify(this.sql.exec(`SELECT key, version, msg FROM commits ORDER BY key`).toArray());
    return null;
  }

  create(source: string, owner: string, title?: string) {
    if (this.exists()) return { error: 'diagram already exists' };
    this.setKv('owner', owner);
    this.newKeys();
    const p = parseOps(source, 'doc');
    if (title) p.ops.unshift({ op: 'set_meta', key: 'title', value: title });
    const r = this.write(p.ops, 'create');
    return { version: r.commit.version, key: r.commit.key, diagnostics: p.diagnostics, report: report(r.doc, this.scene!) };
  }

  patch(text: string, message?: string) {
    const doc = this.load();
    const p = parseOps(text, 'patch', doc);
    const current = versionOf(doc);
    if (p.base && p.base !== current) {
      return { ok: false, conflict: true, version: current, error: `base ${p.base} is stale; current version is ${current}. Re-read and retry, or drop @base.` };
    }
    const errors = p.diagnostics.filter(d => d.severity === 'error');
    if (errors.length) return { ok: false, version: current, diagnostics: p.diagnostics };
    const before = doc;
    const r = this.write(p.ops, message);
    return { ok: true, version: r.commit.version, key: r.commit.key, applied: diffText(before, r.doc).split('\n').slice(1).join('\n').trim(), problems: r.problems, diagnostics: p.diagnostics, report: report(r.doc, this.scene!) };
  }

  read(view: string, around?: string[], depth?: number) {
    return readDiagram(this.load(), view, around, depth);
  }

  query(args: Record<string, unknown>) {
    try { return { text: queryDiagram(this.load(), args) }; }
    catch (error) { return { error: String(error instanceof Error ? error.message : error) }; }
  }

  history(limit = 50) {
    return this.sql.exec(`SELECT key, version, ops, msg FROM commits ORDER BY key DESC LIMIT ?`, limit).toArray()
      .map(r => ({ key: r.key, version: r.version, ops: JSON.parse(r.ops as string).length, msg: r.msg }));
  }

  at(key: string) {
    const past = replay(this.commits(key));
    return { version: versionOf(past), source: print(past), diffToHead: diffText(past, this.load()) };
  }

  private sceneAt(at?: string) {
    if (at) {
      // the latest commit at or before `at`, as it was drawn then
      const row = this.sql.exec(`SELECT scene FROM scenes WHERE key <= ? ORDER BY key DESC LIMIT 1`, at).toArray()[0];
      return row ? (JSON.parse(row.scene as string) as Scene) : layout(replay(this.commits(at)));
    }
    this.load();
    return this.scene ?? layout(this.head!);
  }

  /** the scene as drawn at `at` (or now), with what that version changed highlighted and summarized */
  private compared(at?: string): Scene {
    const scene = structuredClone(this.sceneAt(at));
    const keys = (at ? this.sql.exec(`SELECT key FROM commits WHERE key <= ? ORDER BY key DESC LIMIT 2`, at)
      : this.sql.exec(`SELECT key FROM commits ORDER BY key DESC LIMIT 2`)).toArray().map(r => r.key as string);
    if (keys.length === 2) {
      const log = this.commits(keys[0]);
      caption(scene, replay(log), undefined, replay(log.slice(0, -1)));
    }
    return scene;
  }

  svg(theme?: string, at?: string): string | null {
    return this.exists() ? renderSvg(this.sceneAt(at), { theme }) : null;
  }

  /** native, editable Excalidraw scene with Scribex's layout */
  excalidraw(theme?: string, at?: string): string | null {
    return this.exists() ? JSON.stringify(toExcalidraw(this.sceneAt(at), { theme: theme === 'dark' ? 'dark' : 'light' })) : null;
  }
}

async function hmac(key: string, msg: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg)));
  return btoa(String.fromCharCode(...sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ---------------- MCP over streamable HTTP (stateless JSON responses) ----------------
type Json = Record<string, unknown>;
const text = (t: string, isError = false) => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) });
const stub = (env: Env, id: string) => env.DIAGRAM.get(env.DIAGRAM.idFromName(id));
const idOk = (id: unknown): id is string => typeof id === 'string' && /^[\w-]{16,64}$/.test(id);
/** a diagram the caller does not own answers exactly like one that does not exist */
const missing = (id: unknown) => text(`no diagram '${String(id).slice(0, 64)}'`, true);
const links = (origin: string, id: string, s: { key?: string; exp?: number; sig?: string; revoked?: boolean }) => {
  if (s.revoked) return 'view links: revoked (diagram_share action=rotate to issue new ones)';
  const q = s.key ? `k=${s.key}` : `exp=${s.exp}&sig=${s.sig}`;
  return `${s.exp ? `expires: ${new Date(s.exp * 1000).toISOString()}\n` : ''}view and replay (anyone with this link): ${origin}/d/${id}.html?${q}\n` +
    `svg: ${origin}/d/${id}.svg?${q}\nscene (for <scribex-diagram>, docs at ${origin}/docs): ${origin}/d/${id}.scene.json?${q}\nexcalidraw: ${origin}/d/${id}.excalidraw?${q}`;
};

/** The applied changes, or just "as sent" when they are exactly the patch's own lines (no need to echo them back). */
function appliedNote(sent: string, applied: string): string {
  if (!applied) return ' (no change)';
  const norm = (t: string) => t.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('@base') && !l.startsWith('#')).sort().join('\n');
  return norm(sent) === norm(applied) ? ' as sent' : '\n' + applied;
}

async function callTool(name: string, a: Json, env: Env, origin: string, who: string) {
  const fmt = (o: unknown) => JSON.stringify(o, null, 1);
  switch (name) {
    case 'diagram_check': {
      const { doc, diagnostics } = parse(String(a.source ?? ''));
      const scene = layout(doc);
      const lines = diagnostics.map(d => `line ${d.line}: ${d.severity}: ${d.message}${d.hint ? ` (${d.hint})` : ''}`);
      return text([...lines, report(doc, scene), ...(a.svg ? [renderSvg(scene)] : [])].join('\n'));
    }
    case 'diagram_create': {
      const id = secret(); // 128 random bits
      const r = await stub(env, id).create(String(a.source ?? ''), who, a.title ? String(a.title) : undefined);
      if ('error' in r) return text(String(r.error), true);
      const diag = r.diagnostics.map(d => `line ${d.line}: ${d.severity}: ${d.message}${d.hint ? ` (${d.hint})` : ''}`);
      // private by default: a view link that expires in an hour; diagram_share issues longer-lived ones
      const sh = await stub(env, id).share('link', 3600);
      return text(`id: ${id}\nversion: ${r.version}\n${links(origin, id, sh)}\n${r.report}${diag.length ? '\n' + diag.join('\n') : ''}`);
    }
    case 'diagram_patch': {
      if (!idOk(a.id)) return missing(a.id);
      const s = stub(env, a.id);
      if (!(await s.owns(who))) return missing(a.id);
      const r = await s.patch(String(a.patch ?? ''), a.message ? String(a.message) : undefined);
      if (!r.ok || r.applied === undefined) return text(r.error ?? fmt(r.diagnostics), true);
      return text(`version: ${r.version}\napplied:${appliedNote(String(a.patch ?? ''), r.applied)}\n${r.report}${r.problems?.length ? '\nproblems: ' + r.problems.join('; ') : ''}`);
    }
    case 'diagram_read': {
      if (!idOk(a.id)) return missing(a.id);
      const s = stub(env, a.id);
      if (!(await s.owns(who))) return missing(a.id);
      const r = await s.read(String(a.view ?? 'outline'), a.around as string[] | undefined, a.depth as number | undefined);
      return text(`version: ${r.version}\n${'source' in r ? r.source : r.outline}`);
    }
    case 'diagram_query': {
      if (!idOk(a.id)) return missing(a.id);
      const s = stub(env, a.id);
      if (!(await s.owns(who))) return missing(a.id);
      const { op, nodes, from, to, avoid, depth } = a;
      const r = await s.query({ op, nodes, from, to, avoid, depth });
      return 'error' in r ? text(String(r.error), true) : text(r.text!);
    }
    case 'diagram_history': {
      if (!idOk(a.id) || !(await stub(env, a.id).owns(who))) return missing(a.id);
      return text(fmt(await stub(env, a.id).history(Number(a.limit ?? 50))));
    }
    case 'diagram_at': {
      if (!idOk(a.id) || !(await stub(env, a.id).owns(who))) return missing(a.id);
      const r = await stub(env, a.id).at(String(a.key));
      return text(`version: ${r.version}\n${r.source}\n# diff to current:\n${r.diffToHead}`);
    }
    case 'diagram_share': {
      if (!idOk(a.id) || !(await stub(env, a.id).owns(who))) return missing(a.id);
      const action = String(a.action ?? 'link');
      if (!['link', 'rotate', 'revoke'].includes(action)) return text('action must be link, rotate or revoke', true);
      const ttl = a.ttl === undefined ? undefined : Number(a.ttl);
      return text(links(origin, a.id, await stub(env, a.id).share(action, ttl)));
    }
  }
  return text(`unknown tool '${name}'`, true);
}

async function rpc(msg: Json, env: Env, origin: string, who: string): Promise<Json | null> {
  const id = msg.id ?? null;
  const ok = (result: unknown) => ({ jsonrpc: '2.0', id, result });
  const err = (code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } });
  switch (msg.method) {
    case 'initialize':
      return ok({ protocolVersion: PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'scribex', title: 'Scribex', version: VERSION, websiteUrl: 'https://scribex.dev',
        icons: [{ src: 'https://scribex.dev/icon-512.png', mimeType: 'image/png', sizes: ['512x512'] },
          { src: 'https://scribex.dev/icon.svg', mimeType: 'image/svg+xml', sizes: ['any'] }] },
        instructions: 'Diagrams as text with automatic layout. Create once, then edit with small patches (diagram_patch). Use diagram_query for impact, dependencies, routes and loops instead of tracing edges yourself, and diagram_read view=outline for an overview.' });
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: TOOLS });
    case 'tools/call': {
      const p = (msg.params ?? {}) as Json;
      try { return ok(await callTool(String(p.name), (p.arguments ?? {}) as Json, env, origin, who)); }
      catch (e) { return ok(text(`error: ${String((e as Error)?.message ?? e)}`, true)); }
    }
  }
  if (typeof msg.method === 'string' && msg.method.startsWith('notifications/')) return null;
  return err(-32601, `method not found: ${String(msg.method)}`);
}

/** headers for read-only views: capability URLs must not leak through referrers, indexes or shared caches */
const VIEW_HEADERS = {
  'cache-control': 'private, no-cache',
  'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex, nofollow',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
  'access-control-allow-origin': '*', // no cookies are involved: the link itself is the credential
};
const TYPES: Record<string, string> = {
  svg: 'image/svg+xml; charset=utf-8', excalidraw: 'application/json; charset=utf-8',
  'scene.json': 'application/json; charset=utf-8', 'log.json': 'application/json; charset=utf-8',
};

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    // Bot and abuse protection: Cloudflare rate limits per client IP before any work is done (DDoS protection
    // is automatic in front of every Worker). Bot Fight Mode is not used: MCP clients are automated by design.
    const ip = req.headers.get('cf-connecting-ip') ?? 'unknown';
    if (url.pathname === '/mcp' || url.pathname.startsWith('/d/')) {
      if (!(await allowed(env.RL_IP, ip))) return tooMany();
    }
    if (url.pathname === '/mcp') {
      if (req.method !== 'POST') return new Response('POST JSON-RPC here', { status: 405, headers: { allow: 'POST' } });
      const who = principal(req, env);
      if (who === 'unconfigured') return new Response('server not configured: set the DGM_TOKENS secret', { status: 503 });
      if (!who) {
        // failed logins get a much smaller budget than normal traffic
        if (!(await allowed(env.RL_AUTH_FAIL, ip))) return tooMany();
        return new Response('unauthorized', { status: 401, headers: { 'www-authenticate': 'Bearer' } });
      }
      // anonymous callers share one user, so their budget is counted per IP instead
      if (!(await allowed(env.RL_USER, who === 'public' ? `public:${ip}` : who))) return tooMany();
      if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return new Response('request too large', { status: 413 });
      let body: unknown;
      try {
        const raw = await req.text();
        if (raw.length > MAX_BODY) return new Response('request too large', { status: 413 });
        body = JSON.parse(raw);
      } catch { return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }, { status: 400 }); }
      if (Array.isArray(body) && body.length > 20) return new Response('too many messages in one batch', { status: 413 });
      const msgs = Array.isArray(body) ? body : [body];
      const out = (await Promise.all(msgs.map(m => rpc(m as Json, env, url.origin, who)))).filter(Boolean);
      if (!out.length) return new Response(null, { status: 202 });
      return Response.json(Array.isArray(body) ? out : out[0]);
    }
    const m = /^\/d\/([\w-]{16,64})\.(svg|excalidraw|scene\.json|log\.json)$/.exec(url.pathname);
    if (m && (req.method === 'GET' || req.method === 'HEAD')) {
      const q = url.searchParams;
      // the owner can also read with their bearer token (no link needed)
      const auth = req.headers.has('authorization') ? principal(req, env) : null;
      const who = auth && auth !== 'unconfigured' ? auth : undefined;
      const body = await stub(env, m[1]).view(m[2], { k: q.get('k') ?? undefined, exp: q.get('exp') ?? undefined, sig: q.get('sig') ?? undefined, who },
        q.get('theme') ?? undefined, q.get('at') ?? undefined, q.get('compare') === '1');
      // wrong key, expired link, revoked link and missing diagram are indistinguishable
      if (!body) return new Response('not found', { status: 404, headers: VIEW_HEADERS });
      return new Response(req.method === 'HEAD' ? null : body, { headers: { ...VIEW_HEADERS, 'content-type': TYPES[m[2]] } });
    }
    const page = await sitePage(req, url);
    if (page) return page;
    if (url.pathname.startsWith('/examples/') && (req.method === 'GET' || req.method === 'HEAD')) return galleryImage(url.pathname);
    if (url.pathname.startsWith('/benchmarks')) { const doc = benchmarkDoc(req, url.pathname); if (doc) return doc; }
    if (url.pathname === '/' || url.pathname === '/landing.js') return landing(req, url.pathname === '/landing.js', env.DGM_AUTH === 'off');
    return new Response('not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
