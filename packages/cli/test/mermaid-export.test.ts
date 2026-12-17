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

  it('parses sequence keyword ids and a group label that contains a semicolon (B-58)', async () => {
    const { JSDOM } = await import('jsdom');
    const dom = new JSDOM('<!doctype html><body></body>');
    const g = globalThis as unknown as { window: unknown; document: unknown };
    g.window = dom.window;
    g.document = dom.window.document;
    const mermaid = (await import('mermaid')).default;
    mermaid.initialize({ startOnLoad: false });
    const words = ['loop', 'alt', 'else', 'opt', 'par', 'and', 'rect', 'note', 'box', 'critical', 'break', 'activate', 'deactivate', 'autonumber', 'title', 'participant', 'actor', 'create', 'destroy', 'over', 'link', 'links', 'properties', 'details', 'option', 'accTitle', 'accDescr', 'sequenceDiagram'];
    const lines = ['type: sequence', ...words.map(w => `"${w}": ${w} service`), 'z: Z', ...words.map(w => `${w} -> z: hi`), 'group g: "Edge; tier" {', '  e: Edge', '}', 'e -> z: x'];
    const text = toMermaid(parse(lines.join('\n')).doc);
    expect(text).not.toMatch(/^ {2}participant (loop|note|sequenceDiagram) /m);
    expect(text).toContain('box Edge#59; tier');
    expect(text).toContain('participant n_loop as');
    await mermaid.parse(text);
  });
});

describe('mermaid HTML in labels (B-84)', () => {
  it('escapes &, < and > in flowchart and sequence text without touching entities or <br/>', async () => {
    const flow = parse([
      'title: A < B & C',
      'group g: Q & A <draft> {',
      '  a: Map<String, List<Int>>',
      '  b: x &amp; y; z',
      '}',
      'c: 1 < 2 > 0',
      'd: Title | description <more>',
      'e: say "hi" & bye',
      'a -> b: a < b & c',
      'b -> c',
      'note on a: see <tag> & more',
    ].join('\n')).doc;
    const text = toMermaid(flow);
    expect(text).toContain('["Map#lt;String, List#lt;Int#gt;#gt;"]');
    expect(text).toContain('["x #amp;amp; y; z"]');
    expect(text).toContain('["1 #lt; 2 #gt; 0"]');
    expect(text).toContain('["Title<br/>description #lt;more#gt;"]');
    expect(text).toContain('["say #quot;hi#quot; #amp; bye"]');
    expect(text).toContain('|"a #lt; b #amp; c"|');
    expect(text).toContain('["Q #amp; A #lt;draft#gt;"]');
    expect(text).toContain('["see #lt;tag#gt; #amp; more"]');
    expect(text).not.toContain('#lt;br');
    expect(text).toContain('title: "A < B & C"');

    const seq = toMermaid(parse([
      'type: sequence',
      'title: Seq < A & B',
      'group g: Box <b> & co {',
      '  a: Map<String>',
      '  b: B & C',
      '}',
      'a -> b: x < y & z; #1',
      'a -> b: before | after < z',
      'note on a: see <a> & b',
      'loop until <done> {',
      '  b -> a: ok',
      '}',
    ].join('\n')).doc);
    expect(seq).toContain('box Box #lt;b#gt; #amp; co');
    expect(seq).toContain('participant a as Map#lt;String#gt;');
    expect(seq).toContain('participant b as B #amp; C');
    expect(seq).toContain('x #lt; y #amp; z#59; #35;1');
    expect(seq).toContain('before<br/>after #lt; z');
    expect(seq).toContain('Note over a: see #lt;a#gt; #amp; b');
    expect(seq).toContain('loop until #lt;done#gt;');
    expect(seq).not.toContain('#lt;br');
    expect(seq).toContain('#59;');
    expect(seq).toContain('#35;');

    const seen = (await renderMermaid(text)) + '\n' + (await renderMermaid(seq));
    // Mermaid draws a loop header as `until<done>` (the space before `<` is collapsed in that label).
    for (const label of ['Map<String, List<Int>>', 'x &amp; y; z', '1 < 2 > 0', 'a < b & c', 'Q & A <draft>', 'see <tag> & more', 'Title', 'description <more>', 'say "hi" & bye', 'Map<String>', 'B & C', 'Box <b> & co', 'x < y & z; #1', 'before', 'after < z', 'see <a> & b', 'until<done>']) {
      expect(seen, label).toContain(label);
    }
  });
});

/** Mermaid 11's default HTML labels, measured in jsdom the way the browser measures them. */
let renderSeq = 0;
async function renderMermaid(source: string): Promise<string> {
  const host = globalThis as unknown as { CSSStyleSheet: new () => { insertRule(rule: string, index?: number): number } };
  if (!host.CSSStyleSheet || !('insertRule' in host.CSSStyleSheet.prototype)) {
    host.CSSStyleSheet = class {
      cssRules: { cssText: string }[] = [];
      insertRule(rule: string, index = this.cssRules.length) {
        this.cssRules.splice(index, 0, { cssText: String(rule) });
        return index;
      }
      deleteRule(index: number) { this.cssRules.splice(index, 1); }
      replaceSync(css: string) { this.cssRules = [{ cssText: String(css) }]; }
      replace(css: string) { this.replaceSync(css); return Promise.resolve(this); }
    };
  }
  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true });
  const box = () => ({ x: 0, y: 0, width: 120, height: 24, top: 0, left: 0, right: 120, bottom: 24 });
  for (const Ctor of [dom.window.SVGElement, dom.window.HTMLElement, dom.window.Element]) {
    const proto = Ctor.prototype as unknown as { getBBox: () => object; getBoundingClientRect: () => object; getComputedTextLength: () => number };
    proto.getBBox = box;
    proto.getBoundingClientRect = box;
    proto.getComputedTextLength = () => 120;
  }
  const g = globalThis as unknown as { window: unknown; document: unknown; DOMParser: unknown };
  g.window = dom.window;
  g.document = dom.window.document;
  g.DOMParser = dom.window.DOMParser;
  const mermaid = (await import('mermaid')).default;
  mermaid.initialize({ startOnLoad: false });
  const { svg } = await mermaid.render('b84render' + renderSeq++, source);
  const el = dom.window.document.createElement('div');
  el.innerHTML = svg;
  return el.textContent ?? '';
}
