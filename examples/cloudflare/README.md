# Scribex on your own Cloudflare account

A Worker that runs the Scribex MCP server, share links and replay viewer with your own Durable Objects, domain and
tokens. It is the code scribex.dev runs, from the `scribex/cloudflare` package.

```sh
bun install
bunx wrangler dev                          # http://localhost:8787/mcp, no token needed on localhost
bunx wrangler secret put SCRIBEX_TOKENS    # alice=<32+ character token>,bob=<token>
bunx wrangler deploy
```

npm works too: `npm install`, `npx wrangler deploy`.

Connect an agent to `https://YOUR-DOMAIN/mcp` with the header `Authorization: Bearer <token>`. For Claude Code:

```sh
claude mcp add --transport http scribex https://YOUR-DOMAIN/mcp --header "Authorization: Bearer <token>"
```

- **Your domain.** Uncomment `routes` in `wrangler.jsonc`. Share links use the domain a request arrives on, or `baseUrl`.
- **Your data.** Each diagram is one `DiagramDO` with its commit log in that object's SQLite storage, in your account.
- **Your users.** Each diagram belongs to the token name that created it and is invisible to other names. Pass
  `user(req, env)` to `createScribex` to use your own sign-in instead.
- **Next to your app.** `basePath: '/scribex'` serves everything under one path; `scribex.fetch` returns null for paths
  that are not its own.
- **In your MCP server.** See `registerScribexTools` in the [docs](https://scribex.dev/docs#self-host).
