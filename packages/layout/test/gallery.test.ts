import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from '@scribex/core';
import { layout } from '@scribex/layout';
import { renderSvg } from '@scribex/render-svg';

describe('gallery images match the engine (B-18)', () => {
  const root = fileURLToPath(new URL('../../../gallery/', import.meta.url));
  const dirs = readdirSync(root).filter(d => {
    try { return statSync(join(root, d, 'diagram.dgm')).isFile(); } catch { return false; }
  });

  it('every committed diagram.svg is what the current engine draws', () => {
    expect(dirs.length).toBe(40);
    for (const d of dirs) {
      const src = readFileSync(join(root, d, 'diagram.dgm'), 'utf8');
      const svg = renderSvg(layout(parse(src).doc));
      expect(readFileSync(join(root, d, 'diagram.svg'), 'utf8'), d).toBe(svg);
    }
  });
});
