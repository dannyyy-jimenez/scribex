import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { apply, emptyDoc, parse, type Doc, type Op } from '@scribex/core';

export interface Case { name: string; doc: Doc; kind: 'real' | 'synthetic' }

function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const WORDS = ['Auth', 'Billing', 'Gateway', 'Orders', 'Users', 'Search', 'Cache', 'Queue', 'Worker', 'Ledger', 'Notify', 'Catalog', 'Ingest', 'Report', 'Export'];

/** Layered random DAG with skip edges and a few back edges, like real architecture/flow diagrams. */
export function synthetic(n: number, seed = 1, labels = 0.15): Doc {
  const r = rng(seed);
  const layers = Math.max(2, Math.round(Math.sqrt(n) * 0.9));
  const layerOf: number[] = [];
  const ops: Op[] = [];
  for (let i = 0; i < n; i++) {
    layerOf.push(Math.floor((i / n) * layers));
    const w = WORDS[Math.floor(r() * WORDS.length)];
    ops.push({ op: 'put_node', id: `n${i}`, label: r() < 0.3 ? `${w} service ${i}` : `${w} ${i}`, shape: r() < 0.1 ? 'cylinder' : r() < 0.1 ? 'diamond' : 'box' });
  }
  const byLayer: number[][] = Array.from({ length: layers }, () => []);
  layerOf.forEach((l, i) => byLayer[l].push(i));
  const seen = new Set<string>();
  const add = (a: number, b: number) => {
    const id = `n${a}->n${b}`;
    if (a === b || seen.has(id)) return;
    seen.add(id);
    ops.push({ op: 'put_edge', id, from: `n${a}`, to: `n${b}`, ...(r() < labels ? { label: r() < 0.5 ? 'calls' : 'publishes events' } : {}) });
  };
  for (let i = 0; i < n; i++) {
    const l = layerOf[i];
    if (l + 1 < layers) {
      const k = 1 + Math.floor(r() * 2);
      for (let j = 0; j < k; j++) {
        const skip = r() < 0.15 && l + 2 < layers ? 2 : 1;
        const t = byLayer[l + skip];
        add(i, t[Math.floor(r() * t.length)]);
      }
    }
    if (r() < 0.03 && l > 0) { const t = byLayer[l - 1]; add(i, t[Math.floor(r() * t.length)]); }
  }
  const d = emptyDoc();
  apply(d, ops);
  return d;
}

export function corpus(): Case[] {
  const dir = fileURLToPath(new URL('../../../examples/', import.meta.url));
  const real = readdirSync(dir).filter(f => f.endsWith('.dgm')).sort().map(f => ({ name: f.replace('.dgm', ''), doc: parse(readFileSync(dir + f, 'utf8')).doc, kind: 'real' as const }));
  const syn = [20, 50, 100, 250, 500, 1000].map(n => ({ name: `random-${n}`, doc: synthetic(n, n), kind: 'synthetic' as const }));
  return [...real, ...syn];
}
