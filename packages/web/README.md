# scribex-web

The `<scribex-diagram>` element: live, animated, accessible [Scribex](https://scribex.dev) diagrams in any page.
No framework and no dependencies.

```sh
bun add scribex-web
# or: npm install scribex-web
```

```html
<script type="module">import 'scribex-web';</script>

<!-- a share link from the Scribex MCP server; edits animate in every 5 s -->
<scribex-diagram src="https://scribex.dev/d/ID.scene.json?k=KEY" theme="auto" live="5"></scribex-diagram>
```

Or without a bundler: `<script type="module" src="https://scribex.dev/scribex-web.js"></script>`.

| Attribute | Meaning |
| --- | --- |
| `src` | A `.scene.json` link. Add `&compare=1` to highlight what that version changed |
| `theme` | `light`, `dark` or `auto` (follows the system) |
| `live` | Seconds between refreshes |
| `at` | A version key from the link's `.log.json`. Changing it animates to that version |

Events: `scribex-load`, `scribex-select` (`{ id, kind }`) and `scribex-error`. Setting `element.scene` draws a
scene you already have. With inline source (the `full` and `lazy` builds), set `element.previousSource` to the previous
version's source: the changes are summarized above the diagram and highlighted in it.

| Import | What you get |
| --- | --- |
| `scribex-web` | Draws scenes laid out by the server (8.4 KB gzip) |
| `scribex-web/full` | Also lays out source inside the element, in the browser: every diagram type in one file |
| `scribex-web/lazy` | As `full`, but loads sequence and chart layouts only when a page uses them |

`mount(container, scene, { theme, animate })` draws without the element and returns `{ svg, update, destroy }`. While `animate` (transition ms) is above 0, the edges an update adds, and edges that become highlighted, draw themselves in.

For React and Next.js, use [`scribex-react`](https://www.npmjs.com/package/scribex-react). Docs:
https://scribex.dev/docs#embed. MIT licensed.
