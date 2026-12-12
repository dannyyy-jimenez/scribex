import { readFileSync, writeFileSync } from 'node:fs';
import { parse } from '@scribex/core';
import { renderSvg } from '@scribex/render-svg';
import { dagreEngine, dgm, elkDefault } from './engines.ts';

const dir = new URL('../../../docs/retention/', import.meta.url);
const { doc } = parse(readFileSync(new URL('fixture.dgm', dir), 'utf8'));
for (const engine of [dgm, elkDefault, dagreEngine]) {
  const scene = await engine.run(doc);
  scene.title = doc.meta.title;
  for (const n of scene.nodes) n.style = doc.nodes.get(n.id)!.style;
  writeFileSync(new URL(engine.name + '.svg', dir), renderSvg(scene));
}

// Re-score normalized transcripts. This does not initiate any model calls.
const data: { reconstructions: Record<string,string>; runs: Record<string, string[][]> } =
  JSON.parse(readFileSync(new URL('responses.json', dir), 'utf8'));
const limits = [145, 110, 80, 55, 34, 20];
const names = new Set([...doc.nodes.values()].map(n => n.label));
const links = new Set([...doc.edges.values()].map(e => doc.nodes.get(e.from)!.label + '>' + doc.nodes.get(e.to)!.label));
const report = ['# Recorded agent handoffs', '', '| Layout | Handoffs | Incoming cap | Correct names | Correct edges | False edges |', '|---|---:|---:|---:|---:|---:|'];
for (const [engine, steps] of Object.entries(data.runs)) {
  for (const [i, [key]] of steps.entries()) {
    const seen = new Set<string>(), found = new Set<string>();
    for (const line of data.reconstructions[key].split(';')) {
      const [from, to] = line.split('>');
      seen.add(from);
      if (to) for (const target of to.split(',')) {
        seen.add(target);
        found.add(from + '>' + target);
      }
    }
    const exact = [...found].filter(e => links.has(e)).length;
    report.push(`| ${engine} | ${i} | ${i ? limits[i - 1] : 'image'} | ${[...seen].filter(n => names.has(n)).length}/${names.size} | ${exact}/${links.size} | ${found.size - exact} |`);
  }
}
writeFileSync(new URL('results.md', dir), report.join('\n') + '\n');
