# scribex

Diagrams as text that agents can diff, patch, query and replay, with automatic layout. **Human in the loop:**
agents send small patches against the version they read, and people see exactly what changed.

[Docs](https://scribex.dev/docs) · [Site](https://scribex.dev) · [GitHub](https://github.com/dannyyy-jimenez/scribex)

## CLI

```sh
bunx --bun scribex render checkout.dgm -o checkout.svg
bunx --bun scribex render checkout.dgm --mermaid
bunx --bun scribex diff old.dgm new.dgm
bunx --bun scribex query checkout.dgm impact db
# or with npm: npx scribex …
```

`--bun` runs the CLI on Bun's runtime, about a third faster to start; without it, `bunx` follows the
package's `#!/usr/bin/env node` line and starts Node. Both give identical output, and CI tests both.

PNG output needs one optional dependency: `bun add @resvg/resvg-js` (or `npm install @resvg/resvg-js`), then
`-o checkout.png`.

## Library

The whole engine in one module with no dependencies. It runs in Node 20+, Workers, Deno, Bun and browsers.

```js
import { parse, layout, renderSvg, diffText, patchText, impact } from 'scribex';

const { doc, diagnostics } = parse(`title: Checkout
web: Web app | storefront [external]
api: API | auth, routing [api]
db: Postgres [storage]
web -> api: HTTPS
api -> db`);

const svg = renderSvg(layout(doc), { theme: 'dark' });
```

Also exported: `parseOps`, `print`, `diff`, `patchDoc`, `replay` and `HLC` for commit logs, `query`, `path`,
`cycles`, `outline`, `toExcalidraw` and `toMermaid`. Full TypeScript types are included.

## Your own server on Cloudflare

`scribex/cloudflare` runs the Scribex MCP server, share links and replay viewer on your own Cloudflare account and domain,
with each diagram in one of your Durable Objects. It can also add the tools to an MCP server you already run.

```ts
import { createScribex, type DiagramDO } from 'scribex/cloudflare';
export { DiagramDO } from 'scribex/cloudflare';

const scribex = createScribex<{ DIAGRAMS: DurableObjectNamespace<DiagramDO> }>({ diagrams: env => env.DIAGRAMS });
export default { fetch: async (req, env) => (await scribex.fetch(req, env)) ?? new Response('not found', { status: 404 }) };
```

Setup, auth and the `registerScribexTools` example: https://scribex.dev/docs#self-host

## Related packages

- [`scribex-web`](https://www.npmjs.com/package/scribex-web): the `<scribex-diagram>` element for any page
- [`scribex-react`](https://www.npmjs.com/package/scribex-react): React and Next.js components, with version replay

MIT licensed. The CLI bundles the Geist and Liberation Sans fonts for PNG output, both under the SIL Open Font
License (`fonts/Geist-OFL.txt`, `fonts/LICENSE`).
