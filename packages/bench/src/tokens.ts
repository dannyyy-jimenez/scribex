// Agent context benchmark (deterministic part): tokens an agent spends to READ a diagram and to EDIT it,
// in dgm (source / outline / patch), Mermaid (full rewrite, and a changed-lines lower bound) and Excalidraw JSON
// (full file, and the elements that changed after re-layout). Same information in every format: labels,
// descriptions, groups, edge labels and semantic role styling.
// Tokenizer: o200k_base (js-tiktoken) as a stand-in; Claude's tokenizer differs, ratios are what matter.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { apply, clone, diffText, outline, print } from '@scribex/core';
import { layout, type Scene } from '@scribex/layout';
import { toExcalidraw } from '@scribex/excalidraw';
import { getEncoding } from 'js-tiktoken';
import { corpus } from './corpus.ts';
import { edits, toMermaid } from './formats.ts';

const enc = getEncoding('o200k_base');
const tok = (s: string) => enc.encode(s).length;

const lineDiff = (a: string, b: string) => {
  const count = (s: string) => { const m = new Map<string, number>(); for (const l of s.split('\n')) m.set(l, (m.get(l) ?? 0) + 1); return m; };
  const A = count(a), B = count(b);
  let t = 0;
  for (const [l, n] of B) { const k = n - (A.get(l) ?? 0); if (k > 0) t += k * tok(l + '\n'); }
  for (const [l, n] of A) { const k = n - (B.get(l) ?? 0); if (k > 0) t += k * tok(l + '\n'); }
  return t;
};
const excalidrawChanged = (a: Scene, b: Scene) => {
  const ea = new Map((toExcalidraw(a).elements as { id: string }[]).map(e => [e.id, JSON.stringify(e)]));
  const changed: string[] = [];
  for (const e of toExcalidraw(b).elements as { id: string }[]) { const s = JSON.stringify(e); if (ea.get(e.id) !== s) changed.push(s); }
  const removed = [...ea.keys()].filter(id => !(toExcalidraw(b).elements as { id: string }[]).some(e => e.id === id));
  return tok('[' + changed.join(',') + ']') + tok(JSON.stringify(removed));
};

// ---------- run ----------
const rows: string[] = [];
const sums = { read: { dgm: 0, outline: 0, mermaid: 0, excalidraw: 0 }, edit: { dgm: 0, mermaidFull: 0, mermaidLines: 0, excalidrawChanged: 0, excalidrawFull: 0 } };
const editRows: string[] = [];
for (const c of corpus().filter(c => c.doc.nodes.size <= 250)) {
  const doc = c.doc;
  const src = print(doc), mm = toMermaid(doc);
  const scene = layout(doc);
  const ex = JSON.stringify(toExcalidraw(scene));
  const r = { dgm: tok(src), outline: tok(outline(doc)), mermaid: tok(mm), excalidraw: tok(ex) };
  for (const k of Object.keys(r) as (keyof typeof r)[]) sums.read[k] += r[k];
  rows.push(`| ${c.name} | ${doc.nodes.size} | ${r.dgm} | ${r.outline} | ${r.mermaid} | ${r.excalidraw} | ${(r.mermaid / r.dgm).toFixed(1)}× | ${(r.excalidraw / r.dgm).toFixed(0)}× |`);
  for (const ed of edits(doc)) {
    const after = clone(doc);
    apply(after, ed.ops);
    const patch = diffText(doc, after);
    const sceneAfter = layout(after, { prev: scene });
    const e = {
      dgm: tok(patch),
      mermaidFull: tok(toMermaid(after)),
      mermaidLines: lineDiff(mm, toMermaid(after)),
      excalidrawChanged: excalidrawChanged(scene, sceneAfter),
      excalidrawFull: tok(JSON.stringify(toExcalidraw(sceneAfter))),
    };
    for (const k of Object.keys(e) as (keyof typeof e)[]) sums.edit[k] += e[k];
    editRows.push(`| ${c.name} | ${ed.name} | ${e.dgm} | ${e.mermaidLines} | ${e.mermaidFull} | ${e.excalidrawChanged} | ${e.excalidrawFull} |`);
  }
}
const S = sums;
const md = `# Agent context cost: dgm vs Mermaid vs Excalidraw

Tokens an agent spends to **read** a diagram and to **write an edit**. Every format carries the same
information: labels, descriptions, groups, edge labels and semantic role colours (Mermaid via \`classDef\` /
\`class\` / \`style\` / \`linkStyle\`). Excalidraw is the native file dgm exports (minified JSON), which is what an
agent would read or write through an Excalidraw MCP server. Tokenizer: o200k_base as a stand-in for Claude's
(ratios matter more than absolute counts). Regenerate with \`pnpm tsx packages/bench/src/tokens.ts\`.

## Read

| case | nodes | dgm source | dgm outline | Mermaid | Excalidraw | Mermaid / dgm | Excalidraw / dgm |
|---|---:|---:|---:|---:|---:|---:|---:|
${rows.join('\n')}
| **total** | | **${S.read.dgm}** | **${S.read.outline}** | **${S.read.mermaid}** | **${S.read.excalidraw}** | **${(S.read.mermaid / S.read.dgm).toFixed(1)}×** | **${(S.read.excalidraw / S.read.dgm).toFixed(0)}×** |

## Edit (tokens the agent must output)

- **dgm patch:** \`diffText\` output, \`@base\` guard included; applied server-side, layout stays stable.
- **Mermaid lines:** lower bound for a line-level edit (added plus removed lines, no context or anchors); **Mermaid full** is a rewrite.
- **Excalidraw changed:** every element that differs after re-layout (moved nodes, rerouted arrows), plus removed ids. **Excalidraw full** is a rewrite.

| case | edit | dgm patch | Mermaid lines | Mermaid full | Excalidraw changed | Excalidraw full |
|---|---|---:|---:|---:|---:|---:|
${editRows.join('\n')}
| **total** | | **${S.edit.dgm}** | **${S.edit.mermaidLines}** | **${S.edit.mermaidFull}** | **${S.edit.excalidrawChanged}** | **${S.edit.excalidrawFull}** |

**Summary:**
- **Reading:** Mermaid costs ${(S.read.mermaid / S.read.dgm).toFixed(1)}× and Excalidraw ${(S.read.excalidraw / S.read.dgm).toFixed(0)}× the tokens of dgm source. dgm's outline view costs ${(S.read.outline / S.read.dgm).toFixed(2)}× the source.
- **Editing:** a dgm patch is ${(S.edit.mermaidLines / S.edit.dgm).toFixed(1)}× smaller than the best case for a line edit to Mermaid, ${(S.edit.mermaidFull / S.edit.dgm).toFixed(0)}× smaller than a Mermaid rewrite, and ${(S.edit.excalidrawChanged / S.edit.dgm).toFixed(0)}× smaller than the changed Excalidraw elements.
`;
writeFileSync(fileURLToPath(new URL('../../../docs/tokens.md', import.meta.url)), md);
console.log(md.split('**Summary:**')[1]);
