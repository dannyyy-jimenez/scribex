import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { generated } from '../../../scripts/sync-docs.ts';
import { markdown, routes } from '../src/docs.ts';
import { benchmarkDoc } from '../src/landing.ts';

it('serves the current docs (run pnpm sync:docs after editing one)', () => {
  expect(readFileSync(new URL('../src/docs.gen.ts', import.meta.url), 'utf8')).toBe(generated());
});

it('renders every benchmark page with working internal links and no repository links', async () => {
  const pages = ['/benchmarks', ...Object.values(routes)];
  for (const path of pages) {
    const res = benchmarkDoc(new Request('https://example.org' + path), path)!;
    expect(res, path).toBeDefined();
    expect(res.headers.get('content-type')).toContain('text/html');
    const html = await res.text();
    expect(html).not.toContain('github.com');
    for (const [, href] of html.matchAll(/href="(\/benchmarks[^"#]*)"/g)) expect(pages, `${path} → ${href}`).toContain(href.replace(/\/$/, ''));
  }
  expect(benchmarkDoc(new Request('https://example.org/benchmarks/nope'), '/benchmarks/nope')).toBeUndefined();
  expect(benchmarkDoc(new Request('https://example.org/benchmarks', {method: 'POST'}), '/benchmarks')!.status).toBe(405);
});

it('renders the Markdown the docs use and escapes HTML', () => {
  const html = markdown('# T\n\nA **b** `<c>` [x](bench.md) [y](missing.md)\n\n| a | b |\n|---|---:|\n| 1 | 2 |\n\n- one\n- two', 'tokens.md');
  expect(html).toContain('<h1>T</h1>');
  expect(html).toContain('<strong>b</strong> <code>&lt;c&gt;</code> <a href="/benchmarks/layout">x</a> y');
  expect(html).toContain('<td class="r">2</td>');
  expect(html).toContain('<ul><li>one</li><li>two</li></ul>');
});

it('draws each benchmark table as a chart and keeps the table one click away', async () => {
  for (const [route, charts] of [['/benchmarks/layout', 4], ['/benchmarks/tokens', 2], ['/benchmarks/structure', 20], ['/benchmarks/structure/run-2026-12-12', 2]] as const) {
    const html = await benchmarkDoc(new Request('https://scribex.dev' + route), route)!.text();
    expect(html.match(/<figure class="chart">/g), route).toHaveLength(charts);
    expect(html).toContain('<details class="data"><summary>Show the table</summary>');
    expect(html).not.toMatch(/NaN|Infinity/);
  }
  expect(markdown('| a | b |\n|---|---:|\n| 1 | 2 |', 'tokens.md')).not.toContain('figure');
});
