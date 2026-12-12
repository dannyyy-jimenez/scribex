// Browser bundles for websites, in packages/web/dist: scribex-web.js (server-laid-out scenes), scribex-web.full.js (also
// lays out inline source, one file) and scribex-web.lazy.js (the same, split: sequence and chart layouts load on
// demand from chunks/). ESM, minified, no dependencies.
import { build } from 'esbuild';
import { gzipSync, brotliCompressSync, constants } from 'node:zlib';
import { readFileSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { minify } from 'terser';

// A second pass with terser (safe options only) after esbuild saves about 8% gzip. Set DGM_TERSER=0 to skip it.
async function squeeze(file: string) {
  if (process.env.DGM_TERSER === '0') return;
  const r = await minify(readFileSync(file, 'utf8'), { module: true, ecma: 2020, compress: { passes: 3 }, mangle: true });
  writeFileSync(file, r.code!);
}

const root = fileURLToPath(new URL('..', import.meta.url));
const alias = {
  '@scribex/core': root + 'packages/core/src/index.ts',
  '@scribex/layout': root + 'packages/layout/src/index.ts',
  '@scribex/render-svg': root + 'packages/render-svg/src/index.ts',
};
for (const [entry, out] of [['embed.ts', 'scribex-web.js'], ['embed.full.ts', 'scribex-web.full.js']]) {
  const file = `${root}packages/web/dist/${out}`;
  await build({ entryPoints: [`${root}packages/web/src/${entry}`], outfile: file, bundle: true, minify: true, format: 'esm', platform: 'browser', target: 'es2020', alias, logLevel: 'warning' });
  await squeeze(file);
  const b = readFileSync(file);
  console.log(`${out}: ${(b.length / 1024).toFixed(1)} KB min, ${(gzipSync(b, { level: 9 }).length / 1024).toFixed(1)} KB gzip, ${(brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length / 1024).toFixed(1)} KB brotli`);
}

// The light build is also served by the site, so pages can embed <scribex-diagram> from https://scribex.dev/scribex-web.js.
copyFileSync(`${root}packages/web/dist/scribex-web.js`, `${root}packages/mcp/public/scribex-web.js`);

// Split build. Chunk names carry a content hash, so they can be cached forever.
const dist = `${root}packages/web/dist`;
rmSync(`${dist}/chunks`, { recursive: true, force: true });
const r = await build({ entryPoints: { 'scribex-web.lazy': `${root}packages/web/src/embed.lazy.ts` }, outdir: dist, chunkNames: 'chunks/[name]-[hash]',
  bundle: true, splitting: true, minify: true, format: 'esm', platform: 'browser', target: 'es2020', logLevel: 'warning', metafile: true });
const kb = (n: number) => (n / 1024).toFixed(1);
for (const f of Object.keys(r.metafile.outputs).filter(f => f.endsWith('.js')).sort()) {
  await squeeze(`${root}${f}`);
  const b = readFileSync(`${root}${f}`);
  console.log(`  ${f.replace('packages/web/dist/', '')}: ${kb(b.length)} KB min, ${kb(gzipSync(b, { level: 9 }).length)} KB gzip, ${kb(brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length)} KB brotli`);
}
