// Bundle sizes (minified, gzip and brotli; browsers accept brotli and Cloudflare serves it) for our packages and the engines we compare against.
import { build } from 'esbuild';
import { gzipSync, brotliCompressSync, constants } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';

const root = fileURLToPath(new URL('..', import.meta.url));
const alias = {
  '@scribex/core': root + 'packages/core/src/index.ts',
  '@scribex/layout': root + 'packages/layout/src/index.ts',
  '@scribex/render-svg': root + 'packages/render-svg/src/index.ts',
  '@scribex/web': root + 'packages/web/src/index.ts',
};
const brotli = (b: Uint8Array) => brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
async function size(name: string, contents: string, resolveDir = root) {
  try {
    const r = await build({
      stdin: { contents, resolveDir, loader: 'ts' }, bundle: true, minify: true, write: false, format: 'esm',
      platform: 'browser', alias, logLevel: 'silent', treeShaking: true,
    });
    const bytes = r.outputFiles[0].contents;
    return { name, min: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length, br: brotli(bytes) };
  } catch (e) { return { name, min: NaN, gzip: NaN, br: NaN, error: String(e).split('\n')[0] }; }
}
const bench = root + 'packages/bench';
const rows = [
  await size('dgm web renderer (browser, no layout)', `export { mount } from '@scribex/web';`),
  await size('dgm render-svg', `export { renderSvg } from '@scribex/render-svg';`),
  await size('dgm core: parse, print, diff, patch, log', `export { parseDoc, print, diff, diffText, patchDoc, commit, replay, HLC } from '@scribex/core';`),
  await size('dgm core: everything (with query)', `export * from '@scribex/core';`),
  await size('dgm flowchart engine (parseDoc+layoutFlowchart+svg)', `import { parseDoc } from '@scribex/core'; import { layoutFlowchart } from '@scribex/layout'; import { renderSvg } from '@scribex/render-svg'; export const r = (s: string) => renderSvg(layoutFlowchart(parseDoc(s).doc));`),
  await size('dgm full engine, every kind (parse+layout+svg)', `import { parse } from '@scribex/core'; import { layout } from '@scribex/layout'; import { renderSvg } from '@scribex/render-svg'; export const r = (s: string) => renderSvg(layout(parse(s).doc));`),
];
if (existsSync(bench + '/node_modules')) {
  rows.push(await size('dagre (layout only)', `export { default } from '@dagrejs/dagre';`, bench));
  rows.push(await size('elkjs (layout only)', `export { default } from 'elkjs/lib/elk.bundled.js';`, bench));
  rows.push(await size('mermaid (full)', `export { default } from 'mermaid';`, bench));
}
const kb = (n: number) => (Number.isNaN(n) ? 'n/a' : (n / 1024).toFixed(1) + ' KB');
console.log('| bundle | min | min+gzip | min+brotli |\n|---|---:|---:|---:|');
for (const r of rows) console.log(`| ${r.name} | ${kb(r.min)} | ${kb(r.gzip)} | ${kb(r.br)} |${(r as any).error ? ' ' + (r as any).error : ''}`);

// README quotes these gzip figures. A tenth of a kilobyte of drift (esbuild byte noise) is allowed;
// a real size change still fails until the README is updated.
const near = (gzip: number, readme: string) => {
  const base = gzip / 1024;
  for (let d = -1; d <= 1; d++) if (readme.includes((base + d / 10).toFixed(1) + ' KB')) return true;
  return false;
};
if (process.argv.includes('--check')) {
  const readme = readFileSync(root + 'README.md', 'utf8');
  const quoted = rows.filter(r => r.name.startsWith('dgm ') && !Number.isNaN(r.gzip));
  const missing = quoted.filter(r => !near(r.gzip, readme));
  if (missing.length) {
    console.error('README.md is missing the measured gzip size for:\n' + missing.map(r => `  ${r.name}: ${kb(r.gzip)}`).join('\n'));
    process.exit(1);
  }
}
