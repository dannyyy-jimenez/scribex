// Scribex on your own Cloudflare account: your Durable Objects, your domain, your tokens.
//   bun install && bunx wrangler secret put SCRIBEX_TOKENS   (name=token pairs, tokens of 32+ characters)
//   bunx wrangler deploy
// Then point an MCP client at https://YOUR-DOMAIN/mcp with `Authorization: Bearer <token>`.
import { createScribex, type DiagramDO } from 'scribex/cloudflare';

// the Durable Object class must be exported from the Worker's main module
export { DiagramDO } from 'scribex/cloudflare';

interface Env {
  DIAGRAMS: DurableObjectNamespace<DiagramDO>;
  /** `alice=<token>,bob=<token>`: each diagram belongs to the name that created it */
  SCRIBEX_TOKENS?: string;
  RL?: RateLimit;
}

const scribex = createScribex<Env>({
  diagrams: env => env.DIAGRAMS,
  // serve everything under a path, to share a domain with your app: /scribex/mcp, /scribex/d/ID.html, ...
  // basePath: '/scribex',
});

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const ip = req.headers.get('cf-connecting-ip') ?? 'unknown';
    if (env.RL && !(await env.RL.limit({ key: ip })).success) return new Response('rate limit exceeded', { status: 429 });
    // Scribex answers its own routes and returns null for everything else
    return (await scribex.fetch(req, env)) ?? new Response('not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
