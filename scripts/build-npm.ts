// The npm packages, in dist-npm/<name>, ready for `npm publish dist-npm/<name>`:
//   scribex        the engine (parse, diff, patch, replay, query, layout, SVG/Excalidraw/Mermaid) and the CLI
//   scribex-web    <scribex-diagram> and mount() for browsers, plus the CDN builds
//   scribex-react  React and Next.js components (built by scripts/build-react.ts)
// Each is one self-contained bundle with bundled types: no @scribex/* dependencies to version in lockstep.
// The release workflow (.github/workflows/release.yml) runs this and publishes with provenance.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = `${root}dist-npm`;
const repository = (directory: string) => ({ type: 'git', url: 'git+https://github.com/dannyyy-jimenez/scribex.git', directory });
const common = { license: 'MIT', author: 'Scribex contributors', homepage: 'https://scribex.dev/docs', bugs: 'https://github.com/dannyyy-jimenez/scribex/issues', type: 'module' };
const alias = Object.fromEntries(['core', 'layout', 'render-svg', 'excalidraw', 'web'].map(p => [`@scribex/${p}`, `${root}packages/${p}/src/index.ts`]));
const run = (cmd: string, args: string[]) => execFileSync(cmd, args, { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
const dts = (entry: string, file: string, project = 'tsconfig.json') => run(`${root}node_modules/.bin/dts-bundle-generator`, ['--project', project, '--no-check', '--silent', '-o', file, entry]);
const version = (pkg: string) => JSON.parse(readFileSync(`${root}packages/${pkg}/package.json`, 'utf8')).version as string;
const write = (dir: string, manifest: object) => writeFileSync(`${dir}/package.json`, JSON.stringify(manifest, null, 2) + '\n');

for (const name of ['scribex', 'scribex-web']) rmSync(`${out}/${name}`, { recursive: true, force: true });

// ---- scribex: library + CLI ----
{
  const dir = `${out}/scribex`;
  mkdirSync(`${dir}/dist`, { recursive: true });
  await build({ entryPoints: [`${root}packages/scribex/src/index.ts`], outfile: `${dir}/dist/index.js`, bundle: true, format: 'esm',
    platform: 'neutral', target: 'es2022', alias, logLevel: 'warning' });
  // the CLI finds its fonts at ../fonts from dist/cli.js, as it does from src/main.ts in the repo
  await build({ entryPoints: [`${root}packages/cli/src/main.ts`], outfile: `${dir}/dist/cli.js`, bundle: true, format: 'esm',
    platform: 'node', target: 'node20', alias, external: ['@resvg/resvg-js'], logLevel: 'warning' });
  chmodSync(`${dir}/dist/cli.js`, 0o755);
  dts(`${root}packages/scribex/src/index.ts`, `${dir}/dist/index.d.ts`);
  // scribex/cloudflare: the Durable Object, MCP tools, share links and replay viewer for your own Cloudflare account,
  // with the <scribex-diagram> bundle embedded so the viewer is served from your own origin
  const webJs = readFileSync(`${root}packages/web/dist/scribex-web.js`, 'utf8');
  // Geist (variable, Latin; OFL) for the viewer page, served from your origin too
  const font = readFileSync(`${root}packages/mcp/public/fonts/geist.woff2`).toString('base64');
  await build({ entryPoints: [`${root}packages/cloudflare/src/index.ts`], outfile: `${dir}/dist/cloudflare.js`, bundle: true, format: 'esm',
    platform: 'neutral', target: 'es2022', alias, external: ['cloudflare:workers'], logLevel: 'warning',
    define: { __SCRIBEX_WEB__: JSON.stringify(webJs), __SCRIBEX_FONT__: JSON.stringify(font), __SCRIBEX_WEB_VERSION__: JSON.stringify(version('web')), __SCRIBEX_VERSION__: JSON.stringify(version('scribex')) } });
  dts(`${root}packages/cloudflare/src/index.ts`, `${dir}/dist/cloudflare.d.ts`, 'packages/cloudflare/tsconfig.build.json');
  cpSync(`${root}packages/cli/fonts`, `${dir}/fonts`, { recursive: true });
  copyFileSync(`${root}LICENSE`, `${dir}/LICENSE`);
  copyFileSync(`${root}packages/scribex/README.md`, `${dir}/README.md`);
  write(dir, {
    name: 'scribex', version: version('scribex'), description: 'Diagrams as text that agents can diff, patch, query and replay. Engine and CLI.',
    ...common, repository: repository('packages/scribex'), sideEffects: false,
    exports: {
      '.': { types: './dist/index.d.ts', default: './dist/index.js' },
      './cloudflare': { types: './dist/cloudflare.d.ts', default: './dist/cloudflare.js' },
      './package.json': './package.json',
    },
    main: './dist/index.js', types: './dist/index.d.ts', bin: { scribex: './dist/cli.js' }, files: ['dist', 'fonts'],
    engines: { node: '>=20' },
    peerDependencies: { '@resvg/resvg-js': '^2.6.2' }, peerDependenciesMeta: { '@resvg/resvg-js': { optional: true } },
    keywords: ['diagram', 'diff', 'patch', 'layout', 'svg', 'mermaid', 'excalidraw', 'mcp', 'agents', 'cloudflare', 'durable-objects'],
  });
}

// ---- scribex-web: the browser bundles from scripts/build-web.ts ----
{
  const dir = `${out}/scribex-web`, web = `${root}packages/web/dist`;
  mkdirSync(`${dir}/dist`, { recursive: true });
  for (const f of ['scribex-web.js', 'scribex-web.full.js', 'scribex-web.lazy.js']) copyFileSync(`${web}/${f}`, `${dir}/dist/${f}`);
  if (existsSync(`${web}/chunks`)) cpSync(`${web}/chunks`, `${dir}/dist/chunks`, { recursive: true });
  // types: the light build's, and the full build's (which also exports parseDoc and layout)
  dts(`${root}packages/web/src/embed.ts`, `${dir}/dist/scribex-web.d.ts`);
  dts(`${root}packages/web/src/embed.full.ts`, `${dir}/dist/scribex-web.full.d.ts`);
  copyFileSync(`${dir}/dist/scribex-web.d.ts`, `${dir}/dist/scribex-web.lazy.d.ts`);
  // document.querySelector('scribex-diagram') is typed by the main entry only: declaring it in every entry
  // would conflict in a project that imports two of them
  const element = `\ndeclare global {\n\tinterface HTMLElementTagNameMap {\n\t\t'scribex-diagram': ScribexDiagram;\n\t}\n}\n`;
  writeFileSync(`${dir}/dist/scribex-web.d.ts`, readFileSync(`${dir}/dist/scribex-web.d.ts`, 'utf8') + element);
  copyFileSync(`${root}LICENSE`, `${dir}/LICENSE`);
  copyFileSync(`${root}packages/web/README.md`, `${dir}/README.md`);
  write(dir, {
    name: 'scribex-web', version: version('web'), description: 'The <scribex-diagram> element and renderer: live, animated, accessible diagrams in any page.',
    ...common, repository: repository('packages/web'),
    // importing registers <scribex-diagram>
    sideEffects: true,
    exports: {
      '.': { types: './dist/scribex-web.d.ts', default: './dist/scribex-web.js' },
      './full': { types: './dist/scribex-web.full.d.ts', default: './dist/scribex-web.full.js' },
      './lazy': { types: './dist/scribex-web.lazy.d.ts', default: './dist/scribex-web.lazy.js' },
      './package.json': './package.json',
    },
    main: './dist/scribex-web.js', types: './dist/scribex-web.d.ts', module: './dist/scribex-web.js',
    unpkg: './dist/scribex-web.js', jsdelivr: './dist/scribex-web.js', files: ['dist'],
    keywords: ['diagram', 'web-component', 'custom-element', 'svg', 'scribex'],
  });
}

if (!existsSync(`${out}/scribex-react/package.json`)) throw new Error('run pnpm build:react first');
for (const name of ['scribex', 'scribex-web', 'scribex-react']) {
  const m = JSON.parse(readFileSync(`${out}/${name}/package.json`, 'utf8'));
  console.log(`${m.name}@${m.version}  dist-npm/${name}`);
}
