import { expect, it } from 'vitest';
import { parse } from '@scribex/core';
import { layout } from '@scribex/layout';
import { mount } from '@scribex/web';

class El {
  children: El[] = [];
  attrs: Record<string, string> = {};
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  textContent = '';
  innerHTML = '';
  constructor(readonly tag: string) {}
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  getAttribute(k: string) { return this.attrs[k]; }
  appendChild(c: El) { this.children.push(c); return c; }
  append(...cs: El[]) { cs.forEach(c => this.appendChild(c)); }
  remove() {}
}

it('draws the code contract panel when a scene is mounted (B-35)', () => {
  const g = globalThis as { document?: { createElementNS: (ns: string, tag: string) => El } };
  const prev = g.document;
  g.document = { createElementNS: (_ns, tag) => new El(tag) };
  try {
    const scene = layout(parse(`type: sequence
goal: Keep the stock
consumers: user
user: User
api: API [api]
user -> api: reserve [ref=M1, signature="reserve()", file=src/holds.ts, change=new, method=reserve]
`).doc);
    const host = new El('div');
    const view = mount(host as unknown as Element, scene, { theme: 'light', animate: 0 });
    const svg = host.children[0];
    const html = JSON.stringify(svg);
    expect(html).toContain('Files, methods and tests');
    expect(html).toContain('data-contract');
    expect(html).toContain('.gl');
    view.destroy();
  } finally {
    g.document = prev;
  }
});

it('scopes each mounted diagram\'s transition to that diagram (B-70)', () => {
  const g = globalThis as { document?: { createElementNS: (ns: string, tag: string) => El }; requestAnimationFrame?: (fn: () => void) => number };
  const prev = g.document;
  const prevFrame = g.requestAnimationFrame;
  g.document = { createElementNS: (_ns, tag) => new El(tag) };
  g.requestAnimationFrame = () => 0;
  try {
    const scene = layout(parse('a: A\nb: B\na -> b').doc);
    const host = new El('div');
    const other = new El('div');
    mount(host as unknown as Element, scene, { theme: 'light', animate: 200 });
    mount(other as unknown as Element, scene, { theme: 'light', animate: 400 });
    const svg = host.children[0], svg2 = other.children[0];
    const cls = (el: El) => el.attrs.class ?? '';
    expect(cls(svg)).toMatch(/sxm-[0-9a-z]+/);
    expect(cls(svg)).not.toBe(cls(svg2));
    const style = (el: El) => el.children.find(c => c.tag === 'style')!.textContent;
    const mine = cls(svg).split(' ').find(c => c.startsWith('sxm-'))!;
    expect(style(svg)).toContain(`:where(.${mine})`);
    expect(style(svg)).toContain('200ms');
    expect(style(svg)).not.toContain('400ms');
    expect(style(svg2)).toContain('400ms');
    expect(style(svg2)).not.toContain(mine);
  } finally {
    g.document = prev;
    g.requestAnimationFrame = prevFrame;
  }
});

it('draws in the edges an update adds, and the highlighted ones, but not the rest', () => {
  const g = globalThis as { document?: { createElementNS: (ns: string, tag: string) => El }; requestAnimationFrame?: (fn: () => void) => number };
  const prev = g.document, prevFrame = g.requestAnimationFrame;
  g.document = { createElementNS: (_ns, tag) => new El(tag) };
  g.requestAnimationFrame = () => 0;
  try {
    const one = layout(parse('a: A\nb: B\nc: C\na -> b').doc);
    const two = layout(parse('a: A\nb: B\nc: C\na -> b\nb -> c\na -> c: later [dashed]').doc, { prev: one });
    const host = new El('div');
    const view = mount(host as unknown as Element, one, { theme: 'light', animate: 300 });
    const svg = host.children[0];
    const root = svg.children.find(c => c.tag === 'g' && c.children.length > 3)!;
    const [, , edges, labels] = root.children;
    expect(svg.attrs.class).toContain('sx-anim');
    expect(svg.children.find(c => c.tag === 'style')!.textContent).toContain('@keyframes sx-draw');
    expect(edges.children[0].innerHTML).not.toContain('sx-dr'); // the first scene has no highlights: drawn as is
    view.update(two);
    const html = edges.children.map(c => c.innerHTML);
    expect(html[0]).not.toContain('sx-dr');                      // a -> b was already there
    expect(html[1]).toMatch(/^<g class="sx-dr" style="--d:0"><path pathLength="1" class="e"/);
    expect(html[2]).toMatch(/^<g class="sx-dr" style="--d:1"><path class="e d"/); // dashed: fades, keeps its dashes
    expect(labels.children[2].innerHTML).toMatch(/^<g class="sx-drl" style="--d:1">/);
    view.update(two);                                            // nothing new: nothing redrawn
    expect(edges.children[1].innerHTML).toBe(html[1]);
    const lit = structuredClone(two);
    lit.edges[0].style = { ...lit.edges[0].style, highlight: 'true' };
    view.update(lit);
    expect(edges.children[0].innerHTML).toMatch(/^<g class="sx-dr" style="--d:0">/);
    const still = new El('div');
    mount(still as unknown as Element, two, { theme: 'light', animate: 0 });
    expect(still.children[0].attrs.class).not.toContain('sx-anim');
  } finally {
    g.document = prev;
    g.requestAnimationFrame = prevFrame;
  }
});
