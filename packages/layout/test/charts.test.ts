import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse, print } from '@scribex/core';
import { layout, layoutNotes, quality } from '@scribex/layout';
import { renderSvg } from '@scribex/render-svg';

const draw = (source: string) => layout(parse(source).doc);

describe('metric views', () => {
  for (const name of ['bubbles', 'heatgraph', 'heatmap', 'pack', 'treemap', 'sunburst', 'force', 'sankey', 'density', 'voronoi']) {
    it(`${name} example survives formatting, with no collisions`, () => {
      const source = readFileSync(new URL(`../../../docs/views/${name}.dgm`, import.meta.url), 'utf8');
      const { doc, diagnostics } = parse(source);
      expect(diagnostics).toEqual([]);
      const scene = layout(doc);
      expect(quality(scene)).toMatchObject({ nodeOverlaps: 0, labelOverlaps: 0, edgeThroughNode: 0 });
      expect(renderSvg(draw(print(doc)))).toBe(renderSvg(scene));
      expect(print(doc)).toBe(print(parse(source).doc));
    });
  }

  it('distinguishes zero, negative and absent cells without allocating a dense grid', () => {
    const scene = draw('type: heatmap\na: A [column=X, value=-1]\nb: B [column=Y, value=0]');
    expect(scene.nodes.filter(n => n.heat !== undefined).map(n => n.heat)).toEqual([0, 1]);
    expect(scene.nodes).toHaveLength(6);
    expect(draw('type: heatmap\na: A [column=X, value=0]').nodes.at(-1)?.heat).toBe(0.5);
  });

  it('counts edges, or uses only supplied measurements', () => {
    const graph = 'type: heatgraph\na -> b -> c';
    expect(draw(graph).nodes.find(n => n.id === 'b')?.heat).toBe(1);
    const scene = draw(graph + '\na: A [value=0]\nc: C [value=30]');
    expect(scene.nodes.find(n => n.id === 'b')?.heat).toBeUndefined();
    expect(scene.nodes.find(n => n.id === 'a')?.heat).toBe(0);
  });

  it('uses a common area scale across clusters and keeps zero labels', () => {
    const s = draw('type: bubbles\ngroup g: G {\na: A [value=4]\n}\nb: B [value=1]\nc: C [value=0]');
    expect(s.nodes.map(n => n.bubbleRadius)).toEqual([40, 20, 0]);
    expect(renderSvg(s)).toContain('>C</text>');
  });

  it('rejects ambiguous or invalid data', () => {
    expect(() => draw('type: heatmap\na: A [column=X, value=2]\nb: A [column=X, value=3]')).toThrow(/Duplicate/);
    expect(() => draw('type: bubbles\na: A [value=-1]')).toThrow(/nonnegative/);
    expect(() => draw('type: heatgraph\na: A [value=NaN]')).toThrow(/finite/);
    expect(() => draw('type: heatmap\na: A [value=3]')).toThrow(/column/);
  });
});

describe('hierarchy labels', () => {
  const treemap = (rows: string) => draw('type: treemap\ntitle: People\n' + rows);
  const labelOf = (scene: ReturnType<typeof draw>, id: string) => scene.nodes.find(n => n.id === id)!.lines;

  it('wraps or shortens a name that does not fit instead of dropping it', () => {
    const scene = treemap('big: Big [value=60]\nappsec: Application security [value=4]\ndet: Detection and response [value=3]');
    const lines = [labelOf(scene, 'appsec'), labelOf(scene, 'det')];
    for (const l of lines) expect(l.length).toBeGreaterThan(0);
    expect(scene.nodes.find(n => n.id === 'summary:top')).toBeUndefined();
    expect(scene.nodes.find(n => n.id === 'det')!.mark!.title).toBe('Detection and response · 3');
  });

  it('lists every item too small to label, largest first, and caps long lists', () => {
    const tiny = Array.from({ length: 12 }, (_, i) => `t${i}: Tiny ${i} [value=1]`).join('\n');
    const scene = treemap('big: Big [value=5000]\n' + tiny);
    const hidden = scene.nodes.filter(n => !n.mark?.branch && n.id !== 'summary:top' && !n.lines.length);
    expect(hidden.length).toBeGreaterThan(8);
    const summary = scene.nodes.find(n => n.id === 'summary:top')!.lines;
    expect(summary[0]).toBe(`Too small to label (${hidden.length} of 13)`);
    expect(summary).toHaveLength(1 + 8 + 1);
    expect(summary.at(-1)).toBe(`and ${hidden.length - 8} more`);
  });

  it('adds no footer when every name fits', () => {
    const scene = treemap('a: Alpha [value=5]\nb: Beta [value=5]');
    expect(scene.nodes.find(n => n.id === 'summary:top')).toBeUndefined();
  });
});

describe('Title | description', () => {
  const sc = (src: string) => layout(parse(src).doc);
  it('shows the title only on sankey, force, bubbles, pack, treemap and sunburst marks', () => {
    for (const type of ['sankey', 'force', 'bubbles', 'pack', 'treemap', 'sunburst']) {
      const body = type === 'sankey' ? 'a: A | first [value=1]\nb: B | second\na -> b [value=3]'
        : type === 'force' ? 'a: A | first\nb: B | second\na -- b'
        : 'group g: G | the group {\na: A | first [value=3]\nb: B | second [value=2]\n}';
      const svg = renderSvg(sc(`type: ${type}\n${body}`));
      const shown = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(m => m[1]).join(' ');
      expect(shown, type).toMatch(/\bA\b/);
      expect(shown, type).not.toMatch(/first|second|the group|\|/);
    }
  });
  it('keeps the description in the tooltip of a hierarchy mark', () => {
    expect(renderSvg(sc('type: treemap\na: Cache | Redis [value=3]\nb: Db | Postgres [value=2]'))).toContain('Cache | Redis · 3');
  });
  it('draws a group description beside its title, in flowcharts and sequences', () => {
    for (const head of ['', 'type: sequence\n']) {
      const s = sc(head + 'group g: Bronze | raw, append-only [storage] {\na: A\nb: B\n}\na -> b');
      expect(s.groups[0]).toMatchObject({ label: 'Bronze', desc: 'raw, append-only' });
      const svg = renderSvg(s);
      expect(svg).toContain('Bronze<tspan class="gd" dx="8">raw, append-only</tspan>');
      expect(svg).not.toContain('Bronze | raw');
    }
  });
});

it('finds a wide obstacle even when narrower boxes end before the edge', () => {
  const s = draw('a -> b\nc: Wide\nd: Narrow');
  const box = (id: string, x: number, w: number) => Object.assign(s.nodes.find(n => n.id === id)!, { x, y: 0, w, h: 40 });
  box('c', 0, 400);
  box('d', 10, 20);
  s.edges[0].points = [300, -20, 300, 80];
  const q = quality(s);
  expect(q.edgeThroughNode).toBe(1);
  expect(layoutNotes(q)).toEqual(['1 edge passes through a node']);
});

it('renders contiguous heat cells with a matching scale and readable ink in both themes', () => {
  const scene = draw('type: heatmap\n'+Array.from({length:101},(_,i)=>
    'n'+i+': Row [column=C'+i+', value='+(i-50)+']').join('\n'));
  expect(scene.heatScale).toEqual({min:-50,max:50});
  const cells = scene.nodes.filter(n=>n.cell);
  for (let i=1;i<cells.length;i++) expect(cells[i].x).toBe(cells[i-1].x+cells[i-1].w);
  const palettes = ['dark','light'].map(theme=>{
    const svg = renderSvg(scene,{theme});
    expect(svg).toContain('<title>Row · C0 · -50</title>');
    const colors = [...svg.matchAll(/<title>Row [^<]+<\/title><rect [^>]*fill="rgb\(([^)]+)\)"[^>]*\/><text [^>]*fill:(#fff|#000)/g)];
    expect(colors).toHaveLength(101);
    return colors.map(([,rgb,ink])=>{
      const [r,g,b] = rgb.split(',').map(c=>((Number(c)/255+.055)/1.055)**2.4);
      const L = .2126*r+.7152*g+.0722*b;
      expect(ink==='#fff' ? 1.05/(L+.05) : (L+.05)/.05).toBeGreaterThanOrEqual(4.5);
      return L;
    });
  });
  expect(palettes[0][0]).toBeLessThan(palettes[0][100]);
  expect(palettes[1][0]).toBeGreaterThan(palettes[1][100]);
  expect(draw('type: heatmap\nn: A [column=B, value=0]').heatScale).toBeUndefined();
});
