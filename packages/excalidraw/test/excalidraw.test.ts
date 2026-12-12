import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse } from '@scribex/core';
import { layout } from '@scribex/layout';
import { toExcalidraw } from '@scribex/excalidraw';

describe('excalidraw export', () => {
  for (const name of ['checkout', 'platform', 'signup', 'dgm-mcp']) {
    it(`${name}: native elements follow the design rules`, () => {
      const doc = parse(readFileSync(`examples/${name}.dgm`, 'utf8')).doc;
      const f = toExcalidraw(layout(doc));
      const els = f.elements as any[];
      const ids = new Set(els.map(e => e.id));
      expect(ids.size).toBe(els.length);
      for (const e of els) {
        expect(e.roughness).toBe(0);
        expect(e.fillStyle).toBe('solid');
        if (e.type === 'text') expect(e.fontFamily).toBe(2);
      }
      const arrows = els.filter(e => e.type === 'arrow');
      expect(arrows.length).toBe(doc.edges.size);
      for (const a of arrows) {
        expect(a.elbowed).toBe(true);
        // orthogonal segments
        for (let i = 0; i + 1 < a.points.length; i++) {
          const [x1, y1] = a.points[i], [x2, y2] = a.points[i + 1];
          expect(Math.abs(x1 - x2) < 0.01 || Math.abs(y1 - y2) < 0.01).toBe(true);
        }
        // bindings point at existing shapes that list the arrow back
        for (const b of [a.startBinding, a.endBinding]) {
          expect(ids.has(b.elementId)).toBe(true);
          expect(els.find(e => e.id === b.elementId).boundElements.some((x: any) => x.id === a.id)).toBe(true);
        }
      }
      const groups = els.filter(e => e.id.startsWith('g:') && e.type === 'rectangle');
      expect(groups.length).toBe(doc.groups.size);
      for (const g of groups) expect(g.strokeStyle).toBe('dashed');
    });
  }
});
