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
