import type { Doc } from '@scribex/core';
import type { Scene } from './types.ts';
import { textWidth } from './measure.ts';

type Point = [number, number];

// Intersect a convex polygon with the half-plane closer to site a than b.
function clip(poly: Point[], a: Point, b: Point) {
  const out: Point[] = [];
  const dx = b[0] - a[0], dy = b[1] - a[1];
  if (!dx && !dy) throw Error('Voronoi sites must be distinct');
  const mid = ((a[0] + b[0]) * dx + (a[1] + b[1]) * dy) / 2;
  const side = ([x, y]: Point) => x * dx + y * dy - mid;
  let prev = poly[poly.length - 1], u = side(prev);
  for (const p of poly) {
    const v = side(p);
    if ((v <= 0) !== (u <= 0)) {
      const t = u / (u - v);
      out.push([prev[0] + t * (p[0] - prev[0]), prev[1] + t * (p[1] - prev[1])]);
    }
    if (v <= 0) out.push(p);
    prev = p; u = v;
  }
  return out;
}

export function spatial(doc: Doc, scene: Scene) {
  const width = 720, height = 480;
  scene.width = width + 64; scene.height = height + 64;
  const sites = [...doc.nodes.values()].map(n => {
    const x = Number(n.style?.x), y = Number(n.style?.y);
    if (!(x >= 0 && x <= 100 && y >= 0 && y <= 100)) throw Error(`${n.id} needs x and y measurements in [0, 100]`);
    return { n, p: [x * width / 100, height - y * height / 100] as Point };
  });
  if (doc.meta.type === 'density') {
    // Gaussian kernel on a fixed grid. Bound work to three standard deviations.
    const grid = new Float64Array(120 * 80);
    let max = 0;
    for (const { p: [x, y], n } of sites) {
      const value = Number(n.style?.value ?? 1);
      if (!(value > 0 && Number.isFinite(value))) throw Error('Density weights must be positive and finite');
      const cx = x / 6 - 0.5, cy = y / 6 - 0.5;
      for (let j = Math.max(0, Math.ceil(cy - 21)); j <= Math.min(79, cy + 21); j++)
        for (let i = Math.max(0, Math.ceil(cx - 21)); i <= Math.min(119, cx + 21); i++) {
          const w = Math.exp(-((cx - i) ** 2 + (cy - j) ** 2) / 98);
          max = Math.max(max, grid[j * 120 + i] += value * w);
        }
    }
    if (!Number.isFinite(max)) throw Error('Density total exceeds numeric range');
    scene.field = Array.from(grid, v => max ? Math.round(31 * v / max) : 0);
  }
  for (const site of sites) {
    const { n, p: [x, y] } = site;
    let polygon: Point[] | undefined;
    if (!scene.field) {
      polygon = [[0, 0], [width, 0], [width, height], [0, height]];
      for (const b of sites) if (b !== site) polygon = clip(polygon, site.p, b.p);
    }
    const w = textWidth(n.label, 14, true) + 16;
    const room = x >= w / 2 && x <= width - w / 2 && y <= height - 32 &&
      sites.every(b => b === site || Math.hypot(x - b.p[0], y - b.p[1]) > Math.hypot(w, 64));
    scene.nodes.push({ id: n.id, shape: 'text', lines: room ? [n.label] : [], style: n.style,
      x: x + 28, y: y + 28, w: 8, h: 8, site: { title: n.label + (n.style?.value ? ' · ' + n.style.value : ''), width: w,
        polygon: polygon?.map(([u, v]) => [u - x + 4, v - y + 4]) } });
  }
}
