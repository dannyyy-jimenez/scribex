# scribex-react

React and Next.js components for [Scribex](https://scribex.dev) diagrams: live embeds and version replay.

```sh
bun add scribex-react
# or: npm install scribex-react
```

```tsx
import { ScribexDiagram, ScribexReplay } from 'scribex-react';

// a live diagram from a share link (polls every 10 s, edits animate in)
<ScribexDiagram src="https://scribex.dev/d/ID.scene.json?k=KEY" live={10} />

// every version: play, step, highlighted changes
<ScribexReplay link="https://scribex.dev/d/ID.html?k=KEY" />
```

`<ScribexReplay>` replays a diagram the way an agent built it: the diagram, what the current step did, a track with
one segment per step that fills while it plays, and a run log of done, current and upcoming steps. It is light or dark
to match `theme`; arrow keys step and space plays. Each step's new connections draw themselves in (not for readers who
prefer reduced motion). `title` adds a small label above, such as the agent or intent.
Retune its colours with CSS variables on any ancestor, or pass `unstyled` and style the `data-scribex-*` parts yourself:

```css
.my-page { --scribex-accent: #0a7cff; --scribex-rule: #e5e7eb; --scribex-bg: transparent; }
```

Variables: `--scribex-accent`, `--scribex-on-accent`, `--scribex-ink`, `--scribex-muted`, `--scribex-rule`,
`--scribex-bg`, `--scribex-mono`.

Diagrams in different themes can share a page: each inlined SVG's styles only reach SVGs drawn in the same theme.

No hosted link needed: lay a diagram out yourself with `parse` and `layout` from `scribex` and pass the result as `scene`.

Works in the Next.js App Router and Pages Router. Fetch the scene in a Server Component and pass it as `scene` to
render the SVG on the server. Full docs: https://scribex.dev/docs#react

MIT licensed.
