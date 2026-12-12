// Writes gallery/README.md and gallery/index.html from the meta.json files that build.ts produced.
//
//   pnpm tsx gallery/scripts/index.ts
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

interface Patch { msg: string; tokens: number; fullTokens: number; quality: string }
interface Meta {
  dir: string; title: string; type: 'flow' | 'state' | 'sequence'; score: number; nodes: number; edges: number;
  crossings: number; width: number; height: number; issues: string | null; layoutMs: number;
  sourceTokens: number; createTokens: number; patches: Patch[]; notes: number;
}

const metas: Meta[] = readdirSync(ROOT)
  .filter(d => /^\d\d-/.test(d) && existsSync(join(ROOT, d, 'meta.json')))
  .sort()
  .map(d => JSON.parse(readFileSync(join(ROOT, d, 'meta.json'), 'utf8')));

const kind = (m: Meta) => (m.type === 'sequence' ? 'sequence' : m.type === 'state' ? 'state machine' : 'architecture / flow');

/** sequences are sized by message count, everything else by node count */
function complexity(m: Meta): string {
  if (m.type === 'sequence') return m.edges >= 28 ? 'very large' : m.edges >= 13 ? 'medium' : 'small';
  return m.nodes >= 60 ? 'very large' : m.nodes >= 20 ? 'large' : m.nodes >= 11 ? 'medium' : 'small';
}

function features(m: Meta): string[] {
  const src = readFileSync(join(ROOT, m.dir, 'diagram.dgm'), 'utf8');
  const f: string[] = [];
  if (/^\s*group /m.test(src)) f.push('groups');
  if (/^\s*(loop|alt|opt|par|critical|break) /m.test(src)) f.push('frames');
  if (/\bnote\b/.test(src) || m.notes) f.push('notes');
  if (/\[[^\]]*\bhighlight\b/.test(src)) f.push('highlight');
  if (/^focus:/m.test(src)) f.push('focus');
  if (/\[[^\]]*\bdecision\b|\[[^\]]*diamond/.test(src)) f.push('decisions');
  return f;
}

const size = (m: Meta) => (m.type === 'sequence' ? `${m.nodes} participants, ${m.edges} messages` : `${m.nodes} nodes, ${m.edges} edges`);
const patchCell = (m: Meta) => m.patches.length
  ? `${m.patches.map(p => p.tokens).join(' + ')} vs ${m.sourceTokens}`
  : '-';

const evolved = metas.filter(m => m.patches.length);
const allPatches = evolved.flatMap(m => m.patches);
const avgRatio = allPatches.reduce((s, p) => s + p.tokens / p.fullTokens, 0) / allPatches.length;
const byTier = (t: string) => metas.filter(m => complexity(m) === t).length;

const rows = metas.map(m => {
  const n = m.dir.slice(0, 2);
  return `| ${n} | [${m.title}](${m.dir}/) | ${kind(m)} | ${complexity(m)} | ${size(m)} | ${m.score} | ${m.layoutMs} | ${m.sourceTokens} | ${patchCell(m)} | <a href="${m.dir}/diagram.png"><img src="${m.dir}/diagram.png" width="220" alt="${m.title}"></a> |`;
});

const readme = `# Gallery: 40 diagrams built through the MCP server

Every diagram here was made the way an agent makes one: JSON-RPC calls to the dgm MCP server
(\`diagram_check\`, \`diagram_create\`, \`diagram_patch\`, \`diagram_read\`, \`diagram_history\`), with the SVG fetched
through the view link the server returns. Nothing was drawn by hand or laid out by the CLI.

The scenarios are real, well-known system designs: protocols, payment flows, chat and streaming backends,
marketplaces, Kubernetes. Each one follows [docs/DESIGN.md](../docs/DESIGN.md): semantic role colours,
\`Title | description\` labels, dashed groups for boundaries, and a reading direction chosen on purpose. Each PNG was
inspected, fixed and rebuilt until it read cleanly.

- ${metas.length} diagrams: ${byTier('small')} small, ${byTier('medium')} medium, ${byTier('large')} large, ${byTier('very large')} very large or dense.
- ${evolved.length} diagrams were evolved: a small first version, then ${allPatches.length} \`diagram_patch\` calls in total. On average a
  patch cost ${Math.round(avgRatio * 100)}% of the tokens of re-sending the full source at that point.
- Quality is the server's own score (0 to 100). Layout time is the median of five local runs of the layout engine.
  Tokens are o200k_base.

## Layout

\`\`\`
NN-slug/
  steps/          inputs: 00-create.dgm, then NN-<message>.patch for evolved diagrams
  diagram.dgm     the canonical source, read back from the server after the last call
  diagram.svg     the SVG served by the view link
  diagram.png     the SVG rasterised at 2x
  mcp-log.md      every tool call and server response (the patch log for evolved diagrams)
  meta.json       counts, quality, layout time and token sizes
\`\`\`

## Regenerate

\`\`\`sh
pnpm install
(cd packages/mcp && npx wrangler dev --port 8802) &   # the same Worker that is deployed
pnpm tsx gallery/scripts/build.ts                       # or a prefix: build.ts 07 26
pnpm tsx gallery/scripts/index.ts                       # README.md and index.html
\`\`\`

\`build.ts\` needs Playwright's Chromium for the PNGs. Set \`DGM_MCP\` to point it at another server.

Layout uses a soft time budget for crossing minimisation, so a slower or busier machine can produce a different
picture from the same source.

## Diagrams

Patch tokens list each \`diagram_patch\` call against the size of the final full source.

| # | Diagram | Kind | Complexity | Size | Quality | Layout ms | Source tokens | Patch tokens | Picture |
|---|---|---|---|---|---|---|---|---|---|
${rows.join('\n')}

## Evolved diagrams

${evolved.map(m => `- **${m.title}** (${m.createTokens} tokens to create): ${m.patches.map(p => `${p.msg} (${p.tokens} vs ${p.fullTokens})`).join('; ')}`).join('\n')}
`;

writeFileSync(join(ROOT, 'README.md'), readme);

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const cards = metas.map(m => `    <figure>
      <a href="${m.dir}/diagram.png"><img src="${m.dir}/diagram.png" alt="${esc(m.title)}" loading="lazy"></a>
      <figcaption><span class="n">${m.dir.slice(0, 2)}</span> ${esc(m.title)}<br><span class="meta">${kind(m)} · ${complexity(m)} · ${size(m)}${m.patches.length ? ` · ${m.patches.length} patches` : ''}</span></figcaption>
    </figure>`).join('\n');

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>dgm gallery</title>
<style>
  :root { color-scheme: light; --ink: #1f2328; --muted: #6b7280; --line: #e5e7eb; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; color: var(--ink); background: #fff; }
  header { max-width: 1400px; margin: 0 auto; padding: 40px 24px 8px; }
  h1 { font-size: 20px; font-weight: 600; margin: 0 0 4px; }
  header p { margin: 0; color: var(--muted); }
  main { max-width: 1400px; margin: 0 auto; padding: 24px; display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 24px; }
  figure { margin: 0; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; display: flex; flex-direction: column; }
  figure a { display: flex; align-items: center; justify-content: center; height: 220px; padding: 12px; background: #fafafa; border-bottom: 1px solid var(--line); }
  figure img { max-width: 100%; max-height: 100%; object-fit: contain; }
  figcaption { padding: 10px 12px; font-weight: 600; }
  .n { color: var(--muted); font-weight: 400; margin-right: 4px; }
  .meta { color: var(--muted); font-weight: 400; font-size: 12px; }
</style>
</head>
<body>
<header>
  <h1>dgm gallery</h1>
  <p>${metas.length} diagrams built through the MCP server. Click a diagram for the full-size PNG.</p>
</header>
<main>
${cards}
</main>
</body>
</html>
`;

writeFileSync(join(ROOT, 'index.html'), html);
console.log(`wrote README.md and index.html for ${metas.length} diagrams`);
