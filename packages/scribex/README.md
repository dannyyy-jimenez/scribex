# scribex

Diagrams as text that agents can diff, patch, query and replay, with automatic layout. **Human in the loop:**
agents send small patches against the version they read, and people see exactly what changed.

[Docs](https://scribex.dev/docs) · [Site](https://scribex.dev) · [GitHub](https://github.com/dannyyy-jimenez/scribex)

## CLI

```sh
npx scribex render checkout.dgm -o checkout.svg
npx scribex render checkout.dgm --mermaid
npx scribex diff old.dgm new.dgm
npx scribex query checkout.dgm impact db
```

PNG output needs one optional dependency: `npm install @resvg/resvg-js`, then `-o checkout.png`.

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

## Related packages

- [`scribex-web`](https://www.npmjs.com/package/scribex-web): the `<scribex-diagram>` element for any page
- [`scribex-react`](https://www.npmjs.com/package/scribex-react): React and Next.js components, with version replay

MIT licensed. The CLI bundles the Liberation Sans fonts for PNG output, under the SIL Open Font License
(`fonts/LICENSE`).
