// React package: packages/react/dist/{index.js,index.d.ts}, plus scribex-react-<version>.tgz in the site's public/
// folder, so `npm install https://scribex.dev/scribex-react-<version>.tgz` works before the package is on npm.
// The bundle includes the renderer; React is the only (peer) dependency. "use client" is kept for Next.js.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const pkg = `${root}packages/react`;
const dist = `${pkg}/dist`;
const { version } = JSON.parse(readFileSync(`${pkg}/package.json`, 'utf8'));
rmSync(dist, { recursive: true, force: true });

await build({
  entryPoints: [`${pkg}/src/index.tsx`], outfile: `${dist}/index.js`, bundle: true, format: 'esm', platform: 'neutral', target: 'es2020',
  jsx: 'automatic', external: ['react', 'react/jsx-runtime'], minify: true, logLevel: 'warning',
  alias: {
    '@scribex/core': `${root}packages/core/src/index.ts`, '@scribex/layout': `${root}packages/layout/src/index.ts`,
    '@scribex/render-svg': `${root}packages/render-svg/src/index.ts`, '@scribex/web': `${root}packages/web/src/index.ts`,
  },
});

// Types: the component's declarations, with the scene types inlined so the package needs no other @scribex package.
execFileSync(`${root}node_modules/.bin/tsc`, ['-p', `${pkg}/tsconfig.build.json`], { stdio: 'inherit' });
const own = readFileSync(`${dist}/types/packages/react/src/index.d.ts`, 'utf8').replace(/^import type \{ Scene \} from '@scribex\/layout';\n/m, '').replace(/^export type \{ Scene \};\n/m, '');
const core = readFileSync(`${root}packages/core/src/types.ts`, 'utf8');
const pick = (name: string) => core.match(new RegExp(`export type ${name} =[\\s\\S]*?;\\n`))![0];
const layoutTypes = readFileSync(`${root}packages/layout/src/types.ts`, 'utf8').split('\nexport interface LayoutOptions')[0].replace(/^import .*\n/m, '');
writeFileSync(`${dist}/index.d.ts`, ['Shape', 'Line', 'Arrow', 'Style'].map(pick).join('') + layoutTypes + '\n' + own);
rmSync(`${dist}/types`, { recursive: true });

// The published shape: its own name and manifest, a README and the license.
const out = `${root}packages/react/.pack`;
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/dist`, { recursive: true });
for (const f of ['index.js', 'index.d.ts']) copyFileSync(`${dist}/${f}`, `${out}/dist/${f}`);
copyFileSync(`${root}LICENSE`, `${out}/LICENSE`);
copyFileSync(`${pkg}/README.md`, `${out}/README.md`);
writeFileSync(`${out}/package.json`, JSON.stringify({
  name: 'scribex-react', version, description: 'React and Next.js components for Scribex diagrams: live embeds and version replay.',
  license: 'MIT', type: 'module', sideEffects: false, homepage: 'https://scribex.dev/docs#react',
  repository: { type: 'git', url: 'git+https://github.com/dannyyy-jimenez/scribex.git', directory: 'packages/react' },
  exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js', default: './dist/index.js' } },
  main: './dist/index.js', module: './dist/index.js', types: './dist/index.d.ts',
  files: ['dist'], peerDependencies: { react: '>=18' }, keywords: ['diagram', 'react', 'nextjs', 'scribex', 'mcp'],
}, null, 2) + '\n');
for (const f of readdirSync(`${root}packages/mcp/public`)) if (/^scribex-react-.*\.tgz$/.test(f)) rmSync(`${root}packages/mcp/public/${f}`);
execFileSync('npm', ['pack', '--pack-destination', `${root}packages/mcp/public`], { cwd: out, stdio: 'ignore' });
rmSync(out, { recursive: true });
const js = readFileSync(`${dist}/index.js`);
console.log(`scribex-react ${version}: ${(js.length / 1024).toFixed(1)} KB min, ${(gzipSync(js, { level: 9 }).length / 1024).toFixed(1)} KB gzip · public/scribex-react-${version}.tgz`);
