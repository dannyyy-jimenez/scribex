import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from '@scribex/core';
import { toMermaid } from '../src/mermaid.ts';

function diagrams(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) diagrams(path, out);
    else if (name.endsWith('.dgm')) out.push(path);
  }
  return out;
}

describe('Mermaid export parses with Mermaid 11', () => {
  it('parses every example and gallery diagram', async () => {
    const { JSDOM } = await import('jsdom');
    const dom = new JSDOM('<!doctype html><body></body>');
    const g = globalThis as unknown as { window: unknown; document: unknown };
    g.window = dom.window;
    g.document = dom.window.document;
    const mermaid = (await import('mermaid')).default;
    mermaid.initialize({ startOnLoad: false });
    const root = new URL('../../../', import.meta.url);
    const files = [...diagrams(new URL('examples', root).pathname), ...diagrams(new URL('gallery', root).pathname)];
    expect(files.length).toBeGreaterThan(40);
    const failed: string[] = [];
    for (const file of files) {
      const { doc, diagnostics } = parse(readFileSync(file, 'utf8'));
      if (diagnostics.some(d => d.severity === 'error') || doc.nodes.size + doc.groups.size === 0) continue;
      const text = toMermaid(doc);
      try {
        await mermaid.parse(text);
      } catch (e) {
        failed.push(`${file}\n${(e as Error).message.split('\n')[0]}\n${text.split('\n').slice(0, 8).join('\n')}`);
      }
    }
    expect(failed, failed.join('\n\n')).toEqual([]);
  }, 120_000);
});
