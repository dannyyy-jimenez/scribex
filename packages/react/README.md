# scribex-react

React and Next.js components for [Scribex](https://scribex.dev) diagrams: live embeds and version replay.

```sh
npm install https://scribex.dev/scribex-react-0.1.0.tgz
```

```tsx
import { ScribexDiagram, ScribexReplay } from 'scribex-react';

// a live diagram from a share link (polls every 10 s, edits animate in)
<ScribexDiagram src="https://scribex.dev/d/ID.scene.json?k=KEY" live={10} />

// every version: play, step, highlighted changes
<ScribexReplay link="https://scribex.dev/d/ID.html?k=KEY" />
```

Works in the Next.js App Router and Pages Router. Fetch the scene in a Server Component and pass it as `scene` to
render the SVG on the server. Full docs: https://scribex.dev/docs#react

MIT licensed.
