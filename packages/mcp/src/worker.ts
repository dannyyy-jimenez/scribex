import { galleryImage } from './gallery.ts';
import scribexPackage from '../../scribex/package.json';
import { landing, benchmarkDoc, sitePage } from './landing.ts';
import { bearerUser, createScribex } from '@scribex/cloudflare';
import type { DiagramDO } from '@scribex/cloudflare';

// The Durable Object class must be exported from the Worker's main module.
export { DiagramDO } from '@scribex/cloudflare';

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

/** Cloudflare rate limit check; a limiter outage lets the request through rather than taking the service down */
async function allowed(lim: RateLimit | undefined, key: string): Promise<boolean> {
  if (!lim) return true;
  try { return (await lim.limit({ key })).success; } catch { return true; }
}
const tooMany = () => new Response('rate limit exceeded', { status: 429, headers: { 'retry-after': '60' } });

/**
 * Hosts wrangler dev and the tests use over plain http. `*.localhost` is reserved for local development.
 * Every other host is a public name: an http request upgrades instead of serving the site in clear text.
 */
function localDevHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1' || host.endsWith('.localhost');
}

/**
 * `wrangler dev` rewrites every request, including ones to 127.0.0.1, onto the custom domain in wrangler.jsonc,
 * so the URL host is scribex.dev. The loopback `cf-connecting-ip` is what still marks that process as local.
 * Cloudflare overwrites this header, so a public client cannot claim it.
 */
function connectingLoopback(req: Request): boolean {
  const ip = req.headers.get('cf-connecting-ip')?.trim().toLowerCase();
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

/** 308 keeps the method and body, so a POST to /mcp is retried on https instead of turned into a GET. */
function httpsRedirect(url: URL): Response {
  const https = new URL(url.href);
  https.protocol = 'https:';
  return new Response(null, { status: 308, headers: { Location: https.href } });
}

function withHsts(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set('Strict-Transport-Security', 'max-age=31536000');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/**
 * The caller's name, from `Authorization: Bearer <token>` (compared in constant time). With no tokens configured the
 * server only answers on localhost; with DGM_AUTH=off, callers without a valid token are the shared user `public`.
 */
export function principal(req: Request, env: Env): string | null | 'unconfigured' {
  const tokens = [env.DGM_TOKENS, env.DGM_TOKEN && `owner=${env.DGM_TOKEN.trim()}`].filter(Boolean).join(',');
  const who = bearerUser(req, tokens);
  if (env.DGM_AUTH === 'off') return who === 'unconfigured' || who === null ? 'public' : who;
  if (who !== 'unconfigured') return who;
  const host = new URL(req.url).hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' ? 'local' : 'unconfigured';
}

/** scribex.dev runs on the same toolkit anyone can deploy (scribex/cloudflare), plus rate limits and the site. */
const scribex = createScribex<Env>({
  diagrams: env => env.DIAGRAM,
  // the site serves its own branded viewer (landing.ts sitePage) and scribex-web.js from static assets
  viewer: false,
  info: { name: 'scribex', title: 'Scribex', version: scribexPackage.version, websiteUrl: 'https://scribex.dev',
    icons: [{ src: 'https://scribex.dev/icon-512.png', mimeType: 'image/png', sizes: ['512x512'] },
      { src: 'https://scribex.dev/icon.svg', mimeType: 'image/svg+xml', sizes: ['any'] }] },
  anonymous: env => env.DGM_AUTH === 'off',
  async user(req, env) {
    const ip = req.headers.get('cf-connecting-ip') ?? 'unknown';
    const who = principal(req, env);
    if (who === 'unconfigured') return new Response('server not configured: set the DGM_TOKENS secret', { status: 503 });
    if (!who) {
      // failed logins get a much smaller budget than normal traffic
      return (await allowed(env.RL_AUTH_FAIL, ip)) ? null : tooMany();
    }
    // anonymous callers share one user, so their budget is counted per IP instead
    if (!(await allowed(env.RL_USER, who === 'public' ? `public:${ip}` : who))) return tooMany();
    return who;
  },
});

async function route(req: Request, env: Env, url: URL): Promise<Response> {
  // Bot and abuse protection: Cloudflare rate limits per client IP before any work is done (DDoS protection
  // is automatic in front of every Worker). Bot Fight Mode is not used: MCP clients are automated by design.
  if (url.pathname === '/mcp' || url.pathname.startsWith('/d/')) {
    if (!(await allowed(env.RL_IP, req.headers.get('cf-connecting-ip') ?? 'unknown'))) return tooMany();
  }
  const api = await scribex.fetch(req, env);
  if (api) return api;
  const page = await sitePage(req, url);
  if (page) return page;
  if (url.pathname.startsWith('/examples/') && (req.method === 'GET' || req.method === 'HEAD')) return galleryImage(url.pathname);
  if (url.pathname.startsWith('/benchmarks')) { const doc = benchmarkDoc(req, url.pathname); if (doc) return doc; }
  if (url.pathname === '/' || url.pathname === '/landing.js') return landing(req, url.pathname === '/landing.js', env.DGM_AUTH === 'off');
  return new Response('not found', { status: 404 });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    // http://localhost (wrangler dev, tests) stays on http. A public host upgrades before any route runs.
    if (url.protocol === 'http:' && !localDevHost(url.hostname) && !connectingLoopback(req)) return httpsRedirect(url);
    const res = await route(req, env, url);
    return url.protocol === 'https:' ? withHsts(res) : res;
  },
} satisfies ExportedHandler<Env>;
