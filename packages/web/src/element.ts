// <scribex-diagram>: drop-in web component for showing dgm diagrams on any page.
//
//   <script type="module" src="scribex-web.js"></script>
//   <scribex-diagram src="https://scribex.dev/d/ID.scene.json?k=KEY"></scribex-diagram>
//
// The server lays the diagram out; the page only draws it (no layout code ships). With the full build
// (scribex-web.full.js) the element can also lay out source written inline:
//
//   <scribex-diagram>
//     api: API Gateway [api]
//     api -> db: reads
//   </scribex-diagram>
//
// Attributes: src, theme (light | dark | auto, default auto), live (seconds between refreshes; edits animate in),
// at (a commit key: show the diagram as it was). With inline source, set the `previousSource` property to the previous
// version's source to summarize and highlight what changed.
// Events: scribex-load ({ scene }), scribex-select ({ id, kind }), scribex-error.
// Everything renders in a shadow root, so page CSS and diagram CSS never collide.
import type { Scene } from '@scribex/layout';
import { mount, hit, type View } from './index.ts';

type LayoutFn = (source: string, before?: string) => Scene | Promise<Scene>;
let layoutSource: LayoutFn | undefined;
/** The full and lazy builds register parse + layout here so inline source works; the light build leaves it unset. */
export function setLayout(fn: LayoutFn) { layoutSource = fn; }

const STYLE = `:host{display:block;position:relative}svg{display:block;width:100%;height:auto;margin:0 auto}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.msg{font:13px/1.4 Geist,Helvetica,Arial,sans-serif;color:#71717A;padding:16px;border:1px dashed #D4D4D8;border-radius:8px}
[data-id]{cursor:pointer}`;

/** a plain-text reading of the diagram for screen readers */
function describe(s: Scene): string {
  const name = new Map(s.nodes.filter(n => !n.style?.activation).map(n => [n.id, n.lines.join(' ')]));
  const items = [...name.values()].filter(Boolean).map(t => `<li>${esc(t)}</li>`).join('');
  const links = s.edges.filter(e => !e.style?.lifeline && !e.style?.pinline && name.has(e.from) && name.has(e.to))
    .map(e => `<li>${esc(name.get(e.from)!)} to ${esc(name.get(e.to)!)}${e.label ? `: ${esc(e.label.lines.join(' '))}` : ''}</li>`).join('');
  return `<ul>${items}</ul>${links ? `<ul>${links}</ul>` : ''}`;
}
const esc = (t: string) => t.replace(/[&<>"]/g, c => `&${({ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot' } as Record<string, string>)[c]};`);

export class ScribexDiagram extends HTMLElement {
  static observedAttributes = ['src', 'theme', 'live', 'at'];
  private root: ShadowRoot;
  private host!: HTMLDivElement;
  private sr!: HTMLDivElement;
  private view?: View;
  private current?: Scene;
  private previous?: string;
  private timer?: ReturnType<typeof setInterval>;
  private ctrl?: AbortController;
  private media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : undefined;
  private onMedia = () => { if ((this.getAttribute('theme') ?? 'auto') === 'auto') this.remount(); };

  constructor() {
    super();
    this.root = this.attachShadow({ mode: 'open' });
    // role=img is on the picture only. The screen-reader text is a sibling: children of role=img are presentational.
    this.root.innerHTML = `<style>${STYLE}</style><div part="diagram" role="img"></div><div class="sr"></div>`;
    this.host = this.root.querySelector('div')!;
    this.sr = this.root.querySelector('.sr')!;
    this.host.addEventListener('click', e => {
      const id = hit(e.target);
      if (!id || !this.current) return;
      const kind = this.current.nodes.some(n => n.id === id) ? 'node' : 'edge';
      this.dispatchEvent(new CustomEvent('scribex-select', { detail: { id, kind }, bubbles: true, composed: true }));
    });
  }

  connectedCallback() {
    this.media?.addEventListener('change', this.onMedia);
    this.refresh();
    this.schedule();
  }
  disconnectedCallback() {
    this.media?.removeEventListener('change', this.onMedia);
    clearInterval(this.timer);
    this.ctrl?.abort();
  }
  attributeChangedCallback(name: string, old: string | null, val: string | null) {
    if (old === val || !this.isConnected) return;
    if (name === 'theme') this.remount();
    else if (name === 'live') this.schedule();
    else { this.refresh(); if (name === 'src') this.schedule(); }
  }

  /** Inline source only: the previous version's source. What changed since it is summarized and highlighted. */
  get previousSource(): string | undefined { return this.previous; }
  set previousSource(source: string | undefined) {
    if (source === this.previous) return;
    this.previous = source;
    if (this.isConnected && !this.getAttribute('src')) this.refresh();
  }

  /** The scene on show. Setting it draws a scene you already have (no fetch), animating from the previous one. */
  get scene(): Scene | undefined { return this.current; }
  set scene(s: Scene | undefined) { if (s) this.show(s); }

  private theme(): string {
    const t = this.getAttribute('theme') ?? 'auto';
    return t === 'auto' ? (this.media?.matches ? 'dark' : 'light') : t;
  }

  private schedule() {
    clearInterval(this.timer);
    const live = Number(this.getAttribute('live'));
    if (live > 0 && this.getAttribute('src')) this.timer = setInterval(() => this.refresh(), Math.max(1, live) * 1000);
  }

  /** fetch (src) or lay out (inline source with the full build), then draw */
  async refresh() {
    const src = this.getAttribute('src');
    if (!src) {
      const text = this.textContent?.trim();
      if (!text) return;
      if (!layoutSource) return this.fail('Inline source needs the full or lazy build (scribex-web.full.js, scribex-web.lazy.js).');
      try {
        const before = this.previous;
        const scene = await layoutSource(text, before?.trim() || undefined);
        // the source may have changed while a layout module was loading
        if (this.textContent?.trim() === text && this.previous === before) this.show(scene);
      } catch (e) { this.fail(String((e as Error).message ?? e)); }
      return;
    }
    this.ctrl?.abort();
    const ctrl = (this.ctrl = new AbortController());
    try {
      const url = new URL(src, location.href);
      const at = this.getAttribute('at');
      if (at) url.searchParams.set('at', at);
      // links are capabilities: never send cookies or the page URL along with them
      const r = await fetch(url, { signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!r.ok) throw new Error(r.status === 404 ? 'Diagram not found, or the link has expired.' : `HTTP ${r.status}`);
      const scene = (await r.json()) as Scene;
      if (!ctrl.signal.aborted) this.show(scene);
    } catch (e) {
      if (!ctrl.signal.aborted) this.fail(String((e as Error).message ?? e));
    }
  }

  private show(s: Scene) {
    const same = this.current && JSON.stringify(this.current) === JSON.stringify(s);
    this.current = s;
    if (!same) {
      if (this.view) { this.view.update(s); this.view.svg.style.maxWidth = `${this.view.svg.getAttribute('width')}px`; }
      else this.remount();
      const label = s.title ? `Diagram: ${s.title}` : 'Diagram';
      this.host.setAttribute('aria-label', label);
      this.sr.innerHTML = describe(s);
    }
    // after the current turn, so a listener attached just after the element is connected still hears it
    queueMicrotask(() => { if (this.isConnected) this.dispatchEvent(new CustomEvent('scribex-load', { detail: { scene: s }, bubbles: true, composed: true })); });
  }

  private remount() {
    this.view?.destroy();
    this.view = undefined;
    this.host.textContent = '';
    if (!this.current) return;
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.view = mount(this.host, this.current, { theme: this.theme(), animate: reduce ? 0 : 300 });
    // scale down to the column, never up past the drawn size
    this.view.svg.style.maxWidth = `${this.view.svg.getAttribute('width')}px`;
  }

  private fail(message: string) {
    this.view?.destroy();
    this.view = undefined;
    this.current = undefined;
    this.host.innerHTML = `<div class="msg" part="message">${esc(message)}</div>`;
    this.host.setAttribute('aria-label', message);
    queueMicrotask(() => { if (this.isConnected) this.dispatchEvent(new CustomEvent('scribex-error', { detail: { message }, bubbles: true, composed: true })); });
  }
}

/** Register <scribex-diagram> (idempotent). */
export function define(name = 'scribex-diagram') {
  if (typeof customElements === 'undefined') return;
  if (!customElements.get(name)) customElements.define(name, class extends ScribexDiagram {});
  // Pages written before the rename keep working.
  if (name === 'scribex-diagram' && !customElements.get('dgm-diagram')) customElements.define('dgm-diagram', class extends ScribexDiagram {});
}
