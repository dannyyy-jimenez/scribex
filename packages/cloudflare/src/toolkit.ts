// Scribex on your own infrastructure: the MCP tools, the read-only share links and the replay viewer, backed by a
// Durable Object namespace in your Cloudflare account. Everything here is plain fetch/Request/Response code; the
// Durable Object class itself is in do.ts (it needs `cloudflare:workers`).
//
//   createScribex(): a fetch handler for /mcp, /d/ID.(svg|scene.json|log.json|excalidraw|html) and the viewer scripts,
//                    standalone or mounted inside a Worker that already does other things
//   registerScribexTools(): the same tools added to an MCP server you already run (@modelcontextprotocol/sdk McpServer,
//                    including Cloudflare's McpAgent)
//   scribexTools() / callScribexTool() / scribexRpc(): the pieces, for any other MCP framework
import { parse, planIntent, planSource, planText, PlanError } from '@scribex/core';
import { diagnose, layout, withBudget } from '@scribex/layout';
import { renderSvg } from '@scribex/render-svg';
import { report, same, secret, type Share, type ViewQuery } from './diagram.ts';
import { TOOLS, createDescription } from './tools.ts';
import { replayScript, viewerPage } from './replay.ts';

export { Diagram, hmac, report, same, secret, type Share, type Sql, type ViewQuery } from './diagram.ts';
export { DSL_PRIMER, PATCH_PRIMER, TOOLS } from './tools.ts';
export { queryDiagram, readDiagram } from './read.ts';
export { player, replayPage, replayScript, replayStyles, viewerPage } from './replay.ts';

type Json = Record<string, unknown>;
type Awaitable<T> = T | Promise<T>;

/** A diagram's methods as a Durable Object stub exposes them (every call is async over RPC). */
export interface DiagramApi {
  owns(who: string): Awaitable<boolean>;
  share(action: string, ttl?: number): Awaitable<Share>;
  view(kind: string, q: ViewQuery, theme?: string, at?: string, compare?: boolean): Awaitable<string | null>;
  create(source: string, owner: string, title?: string): Awaitable<{ error: string; diagnostics?: { line: number; severity: string; message: string; hint?: string }[] } | { version: string; key: string; diagnostics: { line: number; severity: string; message: string; hint?: string }[]; report: string }>;
  patch(text: string, message?: string): Awaitable<{ ok: boolean; version: string; error?: string; diagnostics?: unknown; applied?: string; problems?: string[]; report?: string }>;
  read(view: string, around?: string[], depth?: number): Awaitable<{ version: string; source?: string; outline?: string }>;
  query(args: Record<string, unknown>): Awaitable<{ text?: string; error?: string }>;
  history(limit?: number): Awaitable<unknown[]>;
  at(key: string): Awaitable<{ version: string; source: string; diffToHead: string } | { error: string }>;
}

/**
 * Where diagrams live: your `DurableObjectNamespace<DiagramDO>` binding (`env.DIAGRAMS`), or anything else that
 * maps a diagram id to a DiagramApi.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DiagramNamespace = { idFromName(name: string): any; get(id: any): any };

export interface ToolContext {
  /** the Durable Object namespace (or another store) diagrams are kept in */
  diagrams: DiagramNamespace;
  /** who is calling: each diagram belongs to the user who created it and is invisible to everyone else */
  user: string;
  /** public base URL for share links, e.g. https://diagrams.example.com or https://example.com/scribex */
  baseUrl: string;
  /** prefix added to every tool name, e.g. "scribex_" (default none) */
  prefix?: string;
  /** authentication is off: anonymous callers share one user, so tool text must not say diagrams are private */
  anonymous?: boolean;
}

const text = (t: string, isError = false) => ({ content: [{ type: 'text' as const, text: t }], ...(isError ? { isError: true } : {}) });
const idOk = (id: unknown): id is string => typeof id === 'string' && /^[\w-]{16,64}$/.test(id);
const stub = (ns: DiagramNamespace, id: string): DiagramApi => ns.get(ns.idFromName(id));
/** a diagram the caller does not own answers exactly like one that does not exist */
const missing = (id: unknown) => text(`no diagram '${String(id).slice(0, 64)}'`, true);

const MAX_LINK_TTL = 30 * 86400;

/** How long a view link lasts, in words: 3600 → "1 hour", 2592000 → "30 days". */
function plainDuration(seconds: number): string {
  const s = Math.max(1, Math.round(seconds));
  const unit = (n: number, one: string, many: string) => n === 1 ? `1 ${one}` : `${n} ${many}`;
  if (s % 86400 === 0) return unit(s / 86400, 'day', 'days');
  if (s % 3600 === 0) return unit(s / 3600, 'hour', 'hours');
  if (s % 60 === 0) return unit(s / 60, 'minute', 'minutes');
  return unit(s, 'second', 'seconds');
}

/** ttl for diagram_create and diagram_patch: default 1 hour, same cap as diagram_share. */
function linkTtl(v: unknown, fallback = 3600): number {
  if (v === undefined) return fallback;
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) throw new TypeError('ttl must be a positive number of seconds');
  const n = Math.min(Math.floor(v), MAX_LINK_TTL);
  if (n <= 0) throw new TypeError('ttl must be a positive number of seconds');
  return n;
}

function expiryLine(s: Share, ttl?: number): string {
  if (!s.exp) return '';
  const when = new Date(s.exp * 1000).toISOString();
  const plain = ttl !== undefined ? ` (${plainDuration(ttl)}). For a permanent link, or a longer one (up to 30 days), call diagram_share.` : '';
  return `expires: ${when}${plain}\n`;
}

/** The share links of a diagram, as the tools print them. `ttl` is the lifetime just issued, so create and patch can say when it ends. */
export function shareLinks(baseUrl: string, id: string, s: Share, ttl?: number): string {
  if (s.revoked) return 'view links: revoked (diagram_share action=rotate to issue new ones)';
  const q = s.key ? `k=${s.key}` : `exp=${s.exp}&sig=${s.sig}`;
  const d = `${baseUrl.replace(/\/+$/, '')}/d/${id}`;
  return `${expiryLine(s, ttl)}view and replay (anyone with this link): ${d}.html?${q}\n` +
    `svg: ${d}.svg?${q}\nscene (for <scribex-diagram>, docs at https://scribex.dev/docs#embed): ${d}.scene.json?${q}\nexcalidraw: ${d}.excalidraw?${q}`;
}

/** Links to the version a patch made, with its changes highlighted; none once the owner has revoked view links. */
function changeLinks(baseUrl: string, id: string, s: Share, ttl?: number): string {
  if (s.revoked) return '';
  const q = s.key ? `k=${s.key}` : `exp=${s.exp}&sig=${s.sig}`;
  const d = `${baseUrl.replace(/\/+$/, '')}/d/${id}`;
  return `\n${expiryLine(s, ttl)}view and replay (anyone with this link${s.exp ? `, until ${new Date(s.exp * 1000).toISOString()}` : ''}): ${d}.html?${q}\n` +
    `svg (this change highlighted): ${d}.svg?${q}&compare=1`;
}

/** The applied changes, or just "as sent" when they are exactly the patch's own lines (no need to echo them back). */
function appliedNote(sent: string, applied: string): string {
  if (!applied) return ' (no change)';
  const norm = (t: string) => t.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('@base') && !l.startsWith('#')).sort().join('\n');
  return norm(sent) === norm(applied) ? ' as sent' : '\n' + applied;
}

const renamed = (s: string, prefix: string) => prefix ? s.replace(/\bdiagram_(check|create|patch|read|query|history|at|share|plan)\b/g, `${prefix}diagram_$1`) : s;

/** The tool `name` names, after `prefix`, or null when this server does not expose it. */
function resolveTool(name: string, prefix: string): string | null {
  if (prefix && !name.startsWith(prefix)) return null;
  const tool = name.slice(prefix.length);
  return TOOLS.some(t => t.name === tool) ? tool : null;
}

export interface ToolDef { name: string; description: string; inputSchema: { type: 'object'; properties: Record<string, Json>; required?: readonly string[] } }

/** The tool definitions (JSON Schema), for tools/list. With a prefix, names and cross-references are renamed. */
export function scribexTools(opts: { prefix?: string; anonymous?: boolean } = {}): ToolDef[] {
  const prefix = opts.prefix ?? '';
  return TOOLS.map(t => ({
    name: prefix + t.name,
    description: renamed(t.name === 'diagram_create' ? createDescription(!!opts.anonymous) : t.description, prefix),
    inputSchema: t.inputSchema as ToolDef['inputSchema'],
  }));
}

/** Run one tool call. Returns an MCP CallToolResult; failures are results with isError, never exceptions.
 *  An unknown name is also an isError result here. scribexRpc turns that into a JSON-RPC -32602 error. */
export async function callScribexTool(name: string, a: Json, ctx: ToolContext): Promise<ReturnType<typeof text>> {
  const prefix = ctx.prefix ?? '';
  const tool = resolveTool(name, prefix);
  if (!tool) return text(`unknown tool '${name}'`, true);
  const who = ctx.user, ns = ctx.diagrams;
  const out = (t: string, isError = false) => text(renamed(t, prefix), isError);
  const fmt = (o: unknown) => JSON.stringify(o, null, 1);
  const owned = async (id: unknown): Promise<DiagramApi | null> => idOk(id) && (await stub(ns, id).owns(who)) ? stub(ns, id) : null;
  const needString = (v: unknown, name: string): string => {
    if (typeof v !== 'string') throw new TypeError(`${name} must be a string`);
    return v;
  };
  const optString = (v: unknown, name: string): string | undefined => {
    if (v === undefined) return undefined;
    return needString(v, name);
  };
  const optNumber = (v: unknown, name: string): number | undefined => {
    if (v === undefined) return undefined;
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new TypeError(`${name} must be a number`);
    return v;
  };
  const optBoolean = (v: unknown, name: string): boolean | undefined => {
    if (v === undefined) return undefined;
    if (typeof v !== 'boolean') throw new TypeError(`${name} must be a boolean`);
    return v;
  };
  const stringList = (v: unknown, name: string): string[] | undefined => {
    if (v === undefined) return undefined;
    if (!Array.isArray(v) || v.some(x => typeof x !== 'string')) throw new TypeError(`${name} must be a list of strings`);
    return v;
  };
  // Reject a value whose JSON type is not the one the tool's input schema declares (E-66).
  const checkInput = () => {
    const props = TOOLS.find(t => t.name === tool)!.inputSchema.properties as Record<string, { type?: string; items?: { type?: string } }>;
    for (const [key, value] of Object.entries(a)) {
      const schema = props[key];
      if (!schema) continue;
      if (schema.type === 'boolean') optBoolean(value, key);
      else if (schema.type === 'string') optString(value, key);
      else if (schema.type === 'number') optNumber(value, key);
      else if (schema.type === 'array') {
        // `queries` is a list of question objects. Every other array on these tools is a list of strings.
        // A value that is not an array keeps the same message as a string list (E-66).
        if (schema.items?.type === 'object') { if (!Array.isArray(value)) throw new TypeError(`${key} must be a list of strings`); }
        else stringList(value, key);
      }
    }
  };
  const diagLine = (d: { line: number; severity: string; message: string; hint?: string }) =>
    `line ${d.line}: ${d.severity}: ${d.message}${d.hint ? ` (${d.hint})` : ''}`;
  try {
    checkInput();
    switch (tool) {
      case 'diagram_check': {
        const source = needString(a.source, 'source');
        const svg = optBoolean(a.svg, 'svg') === true;
        const { doc, diagnostics } = parse(source);
        const extra = diagnose(doc).filter(d => !diagnostics.some(p => p.line === d.line && p.message === d.message));
        const all = [...diagnostics, ...extra];
        const lines = all.map(diagLine);
        if (all.some(d => d.severity === 'error')) return out(lines.join('\n') || 'diagram has errors', true);
        const text = withBudget(12_000, () => {
          const scene = layout(doc);
          return [...lines, report(doc, scene), ...(svg ? [renderSvg(scene)] : [])].join('\n');
        });
        return out(text);
      }
      case 'diagram_create': {
        const source = needString(a.source, 'source');
        const title = optString(a.title, 'title');
        const ttl = linkTtl(a.ttl);
        const id = secret(); // 128 random bits
        const r = await stub(ns, id).create(source, who, title);
        if ('error' in r) return out([r.error, ...(r.diagnostics ?? []).map(diagLine)].filter(Boolean).join('\n'), true);
        const diag = r.diagnostics.map(diagLine);
        const sh = await stub(ns, id).share('link', ttl);
        return out(`id: ${id}\nversion: ${r.version}\n${shareLinks(ctx.baseUrl, id, sh, ttl)}\n${r.report}${diag.length ? '\n' + diag.join('\n') : ''}`);
      }
      case 'diagram_patch': {
        const s = await owned(a.id);
        if (!s) return missing(a.id);
        const patch = needString(a.patch, 'patch');
        const message = optString(a.message, 'message');
        const ttl = linkTtl(a.ttl);
        const r = await s.patch(patch, message);
        if (!r.ok || r.applied === undefined) return out(r.error ?? (Array.isArray(r.diagnostics) ? (r.diagnostics as { line: number; severity: string; message: string; hint?: string }[]).map(diagLine).join('\n') : fmt(r.diagnostics)), true);
        const links = r.applied ? changeLinks(ctx.baseUrl, String(a.id), await s.share('link', ttl), ttl) : '';
        return out(`version: ${r.version}\napplied:${appliedNote(patch, r.applied)}\n${r.report ?? ''}${r.problems?.length ? '\nproblems: ' + r.problems.join('; ') : ''}${links}`);
      }
      case 'diagram_read': {
        const s = await owned(a.id);
        if (!s) return missing(a.id);
        const view = optString(a.view, 'view') ?? 'outline';
        if (view !== 'outline' && view !== 'full' && view !== 'neighborhood') throw new TypeError(`unknown view '${view}' (use outline, full or neighborhood)`);
        const around = stringList(a.around, 'around');
        const depth = optNumber(a.depth, 'depth');
        if (depth !== undefined && (!Number.isInteger(depth) || depth < 0 || depth > 100)) throw new TypeError('depth must be an integer from 0 to 100');
        if (view === 'neighborhood' && !around?.length) throw new TypeError('view=neighborhood needs around');
        const r = await s.read(view, around, depth);
        return out(`version: ${r.version}\n${r.source ?? r.outline}`);
      }
      case 'diagram_query': {
        const s = await owned(a.id);
        if (!s) return missing(a.id);
        const { op, nodes, from, to, avoid, depth, queries } = a;
        // Pass op through with queries so queryDiagram can reject a call that sets both.
        const r = await s.query({ op, nodes, from, to, avoid, depth, queries });
        return r.error !== undefined ? out(String(r.error), true) : out(r.text!);
      }
      case 'diagram_history': {
        const s = await owned(a.id);
        if (!s) return missing(a.id);
        const limit = optNumber(a.limit, 'limit') ?? 50;
        if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new TypeError('limit must be an integer from 1 to 500');
        return out(fmt(await s.history(limit)));
      }
      case 'diagram_at': {
        const s = await owned(a.id);
        if (!s) return missing(a.id);
        const key = needString(a.key, 'key');
        const r = await s.at(key);
        if ('error' in r) return out(r.error, true);
        return out(`version: ${r.version}\n${r.source}\n# diff to current:\n${r.diffToHead}`);
      }
      case 'diagram_plan': {
        const ids = stringList(a.ids, 'ids') ?? [], sources = stringList(a.sources, 'sources') ?? [];
        const done = stringList(a.done, 'done') ?? [];
        if (!ids.length && !sources.length) throw new TypeError('pass ids (stored diagrams) or sources: one diagram per task of the intent');
        if (ids.length + sources.length > 200) throw new TypeError('an intent can have at most 200 diagrams');
        const items: { doc: ReturnType<typeof parse>['doc']; ref?: string }[] = [], bad: string[] = [];
        for (const id of new Set(ids)) {
          const s = await owned(id);
          if (!s) return missing(id);
          const r = parse((await s.read('full')).source ?? '');
          items.push({ doc: r.doc, ref: id });
        }
        sources.forEach((src, i) => {
          const r = parse(src);
          const errors = r.diagnostics.filter(d => d.severity === 'error');
          if (errors.length) bad.push(...errors.map(d => `source ${i + 1}: ${diagLine(d)}`));
          items.push({ doc: r.doc, ref: `source ${i + 1}` });
        });
        if (bad.length) return out(bad.join('\n'), true);
        try {
          const plan = planIntent(items, done);
          return out(`${planText(plan)}\n\nplan map (diagram_create this source to share it):\n${planSource(plan)}`);
        } catch (e) {
          if (!(e instanceof PlanError)) throw e;
          const shown = e.problems.slice(0, 40);
          const more = e.problems.length - shown.length;
          return out(`this split is not safe to hand to parallel agents yet (${e.problems.length} problem${e.problems.length === 1 ? '' : 's'}):\n${shown.map(p => '- ' + p).join('\n')}${more ? `\n- and ${more} more` : ''}`, true);
        }
      }
      case 'diagram_share': {
        const s = await owned(a.id);
        if (!s) return missing(a.id);
        const action = optString(a.action, 'action') ?? 'link';
        if (!['link', 'rotate', 'revoke'].includes(action)) return out('action must be link, rotate or revoke', true);
        const ttl = a.ttl === undefined ? undefined : linkTtl(a.ttl);
        return out(shareLinks(ctx.baseUrl, a.id as string, await s.share(action, ttl)));
      }
    }
  } catch (e) {
    return text(`error: ${String((e as Error)?.message ?? e)}`, true);
  }
  return text(`unknown tool '${name}'`, true);
}

/** Newest first. initialize echoes the client's version when it is in this list, and otherwise answers with the latest. */
export const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const;
export const PROTOCOL = PROTOCOLS[0];
const INSTRUCTIONS = 'Diagrams as text with automatic layout. Create once, then edit with small patches (diagram_patch). Use diagram_query for impact, dependencies, routes and loops instead of tracing edges yourself, and diagram_read view=outline for an overview. To split work across parallel agents, write one diagram per task under a shared intent: key and check the split with diagram_plan.';

/** what initialize reports; override to name your own server. icons replace the defaults when set. */
export interface ServerInfo { name: string; title?: string; version: string; websiteUrl?: string; icons?: { src: string; mimeType?: string; sizes?: string[] }[] }
declare const __SCRIBEX_VERSION__: string | undefined;
const DEFAULT_ICONS: NonNullable<ServerInfo['icons']> = [
  { src: 'https://scribex.dev/icon-512.png', mimeType: 'image/png', sizes: ['512x512'] },
  { src: 'https://scribex.dev/icon.svg', mimeType: 'image/svg+xml', sizes: ['any'] },
];
const defaultInfo: ServerInfo = {
  name: 'scribex', title: 'Scribex', version: typeof __SCRIBEX_VERSION__ === 'string' ? __SCRIBEX_VERSION__ : '0.0.0',
  websiteUrl: 'https://scribex.dev', icons: DEFAULT_ICONS,
};

function serverInfo(info?: ServerInfo): ServerInfo {
  // A caller that names its own server keeps its title and website. Only the icon defaults to Scribex.
  if (!info || info === defaultInfo) return defaultInfo;
  return { ...info, icons: info.icons ?? DEFAULT_ICONS };
}

function protocolOf(params: unknown): string {
  const requested = params && typeof params === 'object' && !Array.isArray(params) ? (params as Json).protocolVersion : undefined;
  return typeof requested === 'string' && (PROTOCOLS as readonly string[]).includes(requested) ? requested : PROTOCOL;
}

/** One MCP JSON-RPC message (stateless streamable HTTP). Returns the response, or null for notifications. */
export async function scribexRpc(msg: Json | null, ctx: ToolContext, info: ServerInfo = defaultInfo): Promise<Json | null> {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg))
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
  const id = msg.id ?? null;
  const ok = (result: unknown) => ({ jsonrpc: '2.0', id, result });
  switch (msg.method) {
    case 'initialize':
      return ok({ protocolVersion: protocolOf(msg.params), capabilities: { tools: {} }, serverInfo: serverInfo(info), instructions: renamed(INSTRUCTIONS, ctx.prefix ?? '') });
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: scribexTools({ prefix: ctx.prefix, anonymous: ctx.anonymous }) });
    case 'tools/call': {
      const p = (msg.params ?? {}) as Json;
      const name = typeof p.name === 'string' ? p.name : String(p.name ?? '');
      // Unknown tools are protocol errors. A bad argument or a missing diagram stays a tool result with isError.
      if (!resolveTool(name, ctx.prefix ?? ''))
        return { jsonrpc: '2.0', id, error: { code: -32602, message: `unknown tool '${name}'` } };
      return ok(await callScribexTool(name, (p.arguments ?? {}) as Json, ctx));
    }
  }
  if (typeof msg.method === 'string' && msg.method.startsWith('notifications/')) return null;
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `method not found: ${String(msg.method)}` } };
}

// ---------------- adding the tools to an MCP server you already run ----------------

/** The zod functions registerScribexTools uses (pass your own `z`, v3 or v4, so the versions match your server's). */
export interface ZodLike {
  string(): { describe(d: string): unknown; optional(): unknown };
  number(): { optional(): unknown };
  boolean(): { optional(): unknown };
  array(item: unknown): { optional(): unknown };
  enum(values: [string, ...string[]]): { optional(): unknown };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
interface McpServerLike { registerTool(name: string, config: { description?: string; inputSchema?: any }, cb: (args: any) => any): unknown }

/** JSON Schema properties (the simple kinds the tools use) to a zod raw shape */
function zodShape(z: ZodLike, schema: ToolDef['inputSchema']) {
  const shape: Record<string, unknown> = {};
  for (const [k, p] of Object.entries(schema.properties)) {
    const base = p.enum ? z.enum(p.enum as [string, ...string[]]) : p.type === 'array' ? z.array(z.string()) : p.type === 'number' ? z.number() : p.type === 'boolean' ? z.boolean() : z.string();
    shape[k] = schema.required?.includes(k) ? base : (base as { optional(): unknown }).optional();
  }
  return shape;
}

export interface RegisterOptions extends Omit<ToolContext, 'user'> {
  /** who is calling, or a function that returns it per call (e.g. from your OAuth props) */
  user: string | (() => string | Promise<string>);
}

/**
 * Add the Scribex tools to an MCP server you already run: `registerScribexTools(server, z, { diagrams: env.DIAGRAMS,
 * user, baseUrl })`. Works with @modelcontextprotocol/sdk's McpServer and Cloudflare's McpAgent (`this.server`).
 */
export function registerScribexTools(server: McpServerLike, z: ZodLike, opts: RegisterOptions): void {
  for (const t of scribexTools(opts)) {
    server.registerTool(t.name, { description: t.description, inputSchema: zodShape(z, t.inputSchema) }, async (args: Json) => {
      const user = typeof opts.user === 'function' ? await opts.user() : opts.user;
      return callScribexTool(t.name, args ?? {}, { ...opts, user });
    });
  }
}

// ---------------- a fetch handler: MCP endpoint, share links and the viewer ----------------

/**
 * Who a request is from, by `Authorization: Bearer <token>`. `tokens` is `name=token` pairs, comma separated (tokens
 * shorter than 32 characters are ignored). Every token is compared in constant time. Returns the name, null for no
 * or a wrong token, or 'unconfigured' when there are no usable tokens.
 */
export function bearerUser(req: Request, tokens: string | undefined): string | null | 'unconfigured' {
  const pairs: [string, string][] = [];
  for (const part of (tokens ?? '').split(',')) {
    const i = part.indexOf('=');
    if (i > 0) pairs.push([part.slice(0, i).trim(), part.slice(i + 1).trim()]);
  }
  const usable = pairs.filter(([n, t]) => /^[\w.@-]{1,64}$/.test(n) && t.length >= 32);
  if (!usable.length) return 'unconfigured';
  const got = req.headers.get('authorization') ?? '';
  let who: string | null = null;
  for (const [n, t] of usable) if (same(got, `Bearer ${t}`) && who === null) who = n;
  return who;
}

const isLocal = (req: Request) => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(req.url).hostname);

export interface ScribexOptions<E> {
  /** your Durable Object binding, e.g. `env => env.DIAGRAMS` */
  diagrams: (env: E) => DiagramNamespace;
  /**
   * Who is calling /mcp. Return the user's name, null to answer 401, or a Response to answer with (a 429 from your rate
   * limiter, say). Default: bearer tokens from the SCRIBEX_TOKENS secret (`name=token,name2=token2`); with none set,
   * only localhost is served (as user "local").
   */
  user?: (req: Request, env: E) => Awaitable<string | null | Response>;
  /** path prefix everything is served under, e.g. "/scribex" (default: the root) */
  basePath?: string;
  /** public base URL for links (your domain). Default: the request's origin plus basePath. */
  baseUrl?: string;
  /** serve the MCP endpoint at basePath + "/mcp" (default true; turn off when you add the tools to your own server) */
  mcp?: boolean;
  /** serve /d/ID.html, the replay viewer, and its scripts (default true) */
  viewer?: boolean;
  /** URL of the <scribex-diagram> script for the viewer (default: served by this handler at basePath + "/scribex-web.js") */
  webScript?: string;
  prefix?: string;
  info?: ServerInfo;
  /** largest /mcp request body accepted, in bytes (default 512 KB) */
  maxBody?: number;
  /** authentication is off for this request (anonymous callers share one user) */
  anonymous?: (env: E) => boolean;
}

/** headers for read-only views: capability URLs must not leak through referrers, indexes or shared caches */
export const VIEW_HEADERS = {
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

// The npm build embeds the <scribex-diagram> bundle here; without it the viewer loads it from a CDN.
declare const __SCRIBEX_WEB__: string | undefined;
declare const __SCRIBEX_WEB_VERSION__: string | undefined;
const embeddedWeb = typeof __SCRIBEX_WEB__ === 'string' ? __SCRIBEX_WEB__ : undefined;
// and Geist, the typeface diagrams are measured in (base64 woff2; OFL, license in the package's fonts/ folder)
declare const __SCRIBEX_FONT__: string | undefined;
const embeddedFont = typeof __SCRIBEX_FONT__ === 'string' ? __SCRIBEX_FONT__ : undefined;
let fontBytes: Uint8Array<ArrayBuffer> | undefined;
const cdnWeb = `https://cdn.jsdelivr.net/npm/scribex-web@${typeof __SCRIBEX_WEB_VERSION__ === 'string' ? __SCRIBEX_WEB_VERSION__ : '0.1'}/dist/scribex-web.js`;

/**
 * Scribex as a fetch handler on your own Worker, account and domain. Returns null for paths that are not Scribex's,
 * so it can sit in front of (or behind) your own routes:
 *
 *   const scribex = createScribex<Env>({ diagrams: env => env.DIAGRAMS });
 *   export default { fetch: async (req, env) => (await scribex.fetch(req, env)) ?? new Response('not found', { status: 404 }) };
 */
export function createScribex<E>(opts: ScribexOptions<E>) {
  const base = (opts.basePath ?? '').replace(/\/+$/, '');
  const maxBody = opts.maxBody ?? 512 * 1024;
  const viewer = opts.viewer !== false;
  const webPath = `${base}/scribex-web.js`, replayPath = `${base}/replay.js`, fontPath = `${base}/geist.woff2`;
  const web = opts.webScript ?? (embeddedWeb ? webPath : cdnWeb);
  const webOrigin = /^https?:/.test(web) ? new URL(web).origin : '';
  const viewerCsp = `default-src 'none'; script-src 'self'${webOrigin ? ' ' + webOrigin : ''}; style-src 'unsafe-inline'; font-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors *`;
  let page: string | undefined;
  const user = async (req: Request, env: E): Promise<string | null | Response> => {
    if (opts.user) return opts.user(req, env);
    const e = env as { SCRIBEX_TOKENS?: string; SCRIBEX_TOKEN?: string };
    const who = bearerUser(req, [e.SCRIBEX_TOKENS, e.SCRIBEX_TOKEN && `owner=${e.SCRIBEX_TOKEN}`].filter(Boolean).join(','));
    if (who !== 'unconfigured') return who;
    return isLocal(req) ? 'local' : new Response('server not configured: set the SCRIBEX_TOKENS secret', { status: 503 });
  };
  const ctxFor = (req: Request, env: E, who: string): ToolContext =>
    ({ diagrams: opts.diagrams(env), user: who, baseUrl: opts.baseUrl ?? new URL(req.url).origin + base, prefix: opts.prefix, anonymous: opts.anonymous?.(env) ?? false });

  return {
    /** the context for callScribexTool and scribexRpc, if you route MCP yourself */
    context: ctxFor,
    async fetch(req: Request, env: E): Promise<Response | null> {
      const url = new URL(req.url);
      const p = url.pathname;
      if (base && p !== base && !p.startsWith(base + '/')) return null;
      const rest = p.slice(base.length);

      if (rest === '/mcp' && opts.mcp !== false) {
        if (req.method !== 'POST') return new Response('POST JSON-RPC here', { status: 405, headers: { allow: 'POST' } });
        // Since 2025-06-18 an unsupported MCP-Protocol-Version is a 400. A missing header stays on the old behaviour.
        const protocolHeader = req.headers.get('mcp-protocol-version');
        if (protocolHeader !== null && !(PROTOCOLS as readonly string[]).includes(protocolHeader.trim()))
          return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Unsupported protocol version' } }, { status: 400 });
        const who = await user(req, env);
        if (who instanceof Response) return who;
        if (!who) return new Response('unauthorized', { status: 401, headers: { 'www-authenticate': 'Bearer' } });
        if (Number(req.headers.get('content-length') ?? 0) > maxBody) return new Response('request too large', { status: 413 });
        let body: unknown;
        try {
          const raw = await req.text();
          if (raw.length > maxBody) return new Response('request too large', { status: 413 });
          body = JSON.parse(raw);
        } catch { return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }, { status: 400 }); }
        if (body === null) return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }, { status: 400 });
        // JSON-RPC batches were removed in 2025-06-18. A missing header still accepts them, as 2025-03-26 did.
        const batchesRemoved = protocolHeader !== null && protocolHeader.trim() !== '2025-03-26';
        if (Array.isArray(body) && batchesRemoved)
          return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'JSON-RPC batches are not supported' } }, { status: 400 });
        if (Array.isArray(body) && body.length > 20) return new Response('too many messages in one batch', { status: 413 });
        const ctx = ctxFor(req, env, who);
        const msgs = Array.isArray(body) ? body : [body];
        const out = (await Promise.all(msgs.map(m => scribexRpc(m as Json, ctx, opts.info)))).filter(Boolean);
        if (!out.length) return new Response(null, { status: 202 });
        return Response.json(Array.isArray(body) ? out : out[0]);
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') return null;
      const m = /^\/d\/([\w-]{16,64})\.(svg|excalidraw|scene\.json|log\.json)$/.exec(rest);
      if (m) {
        const q = url.searchParams;
        // the owner can also read with their own credentials (no link needed)
        let who: string | undefined;
        if (req.headers.has('authorization')) { const u = await user(req, env); if (typeof u === 'string') who = u; }
        const body = await stub(opts.diagrams(env), m[1]).view(m[2], { k: q.get('k') ?? undefined, exp: q.get('exp') ?? undefined, sig: q.get('sig') ?? undefined, who },
          q.get('theme') ?? undefined, q.get('at') ?? undefined, q.get('compare') === '1');
        // wrong key, expired link, revoked link and missing diagram are indistinguishable
        if (!body) return new Response('not found', { status: 404, headers: VIEW_HEADERS });
        return new Response(req.method === 'HEAD' ? null : body, { headers: { ...VIEW_HEADERS, 'content-type': TYPES[m[2]] } });
      }
      if (!viewer) return null;
      const js = { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=300', 'x-content-type-options': 'nosniff' };
      if (/^\/d\/[\w-]{16,64}\.html$/.test(rest)) {
        return new Response(req.method === 'HEAD' ? null : (page ??= viewerPage(web, replayPath, embeddedFont ? fontPath : undefined)), {
          headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': viewerCsp, 'cache-control': 'no-cache',
            'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow', 'x-content-type-options': 'nosniff' },
        });
      }
      if (rest === '/replay.js') return new Response(req.method === 'HEAD' ? null : replayScript, { headers: js });
      if (p === fontPath && embeddedFont) {
        fontBytes ??= Uint8Array.from(atob(embeddedFont), c => c.charCodeAt(0)) as Uint8Array<ArrayBuffer>;
        return new Response(req.method === 'HEAD' ? null : fontBytes, { headers: { 'content-type': 'font/woff2', 'cache-control': 'public, max-age=86400', 'x-content-type-options': 'nosniff' } });
      }
      if (p === webPath && embeddedWeb && !opts.webScript) return new Response(req.method === 'HEAD' ? null : embeddedWeb, { headers: { ...js, 'access-control-allow-origin': '*' } });
      return null;
    },
  };
}
