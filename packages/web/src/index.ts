import type { Scene, SceneEdge, SceneNode } from '@scribex/layout';
import { ANIMATE_CSS, THEMES, drawInEdge, drawInLabel, staggerOf, codeCss, scopeCss, themeClass, contractTable, fieldInner, heading, headingHeight, css, edgeInner, esc, focusSets, groupInner, labelInner, nodeInner } from '@scribex/render-svg';

const NS = 'http://www.w3.org/2000/svg';
const FAMILY = "Geist, Helvetica, Arial, 'Liberation Sans', sans-serif";
let mountSeq = 0;

/**
 * animate: transition ms for replay/patch updates; 0 disables. While on, edges an update adds draw themselves in,
 * as do edges that turn highlighted (and the highlighted ones of the first scene).
 */
export interface ViewOptions { theme?: string; animate?: number }
export interface View { svg: SVGSVGElement; update(scene: Scene): void; destroy(): void }

const el = (tag: string, parent: Element) => parent.appendChild(document.createElementNS(NS, tag)) as SVGGElement;
const nodeSig = (n: SceneNode) => `${n.shape}|${n.w}|${n.h}|${n.lines.join('\n')}|${JSON.stringify([n.style, n.sub, n.heat, n.bubbleRadius, n.mark, n.cell, n.cellTitle, n.bar, n.site])}`;

/**
 * Mount a pre-laid-out scene (from the Worker/CLI) and keep it in sync with keyed, minimal DOM updates.
 * No layout code ships to the browser.
 */
export function mount(container: Element, scene: Scene, opts: ViewOptions = {}): View {
  const ms = opts.animate ?? 250;
  // one class per mounted diagram, so an animated transition does not restyle every other diagram of the same theme
  const inst = 'sxm-' + (mountSeq++).toString(36);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('font-family', FAMILY);
  svg.setAttribute('role', 'img');
  svg.setAttribute('class', inst + (opts.animate ?? 250 ? ' sx-anim' : ''));
  const titleEl = document.createElementNS(NS, 'title');
  const descEl = document.createElementNS(NS, 'desc');
  svg.append(titleEl, descEl);
  const style = el('style', svg);
  const header = el('g', svg);
  const root = el('g', svg), groups = el('g', root), panel = el('g', root), edges = el('g', root), labels = el('g', root), nodes = el('g', root), frames = el('g', root);
  if (ms) style.textContent = scopeCss(`.dn{transition:transform ${ms}ms ease,opacity ${ms}ms}`, inst);
  container.appendChild(svg);

  const nodeEls = new Map<string, { g: SVGGElement; sig: string }>();
  const edgeEls = new Map<string, { g: SVGGElement; l: SVGGElement; sig: string; hl: boolean }>();
  let theme = '', first = true;

  const update = (s: Scene) => {
    const t = opts.theme ?? s.theme ?? 'light';
    if (t !== theme || s.contracts || s.goal) {
      theme = t;
      const palette = THEMES[t] ?? THEMES.light;
      // an inlined SVG's <style> reaches the whole page: scope it to this diagram, not every SVG of the palette
      const cls = themeClass(palette);
      svg.setAttribute('class', `${cls} ${inst}${ms ? ' sx-anim' : ''}`);
      style.textContent = scopeCss(css(palette) + (s.contracts || s.goal ? codeCss(palette) : '') + (ms ? `.dn{transition:transform ${ms}ms ease,opacity ${ms}ms}` : ''), inst) + (ms ? ANIMATE_CSS : '');
    }
    titleEl.textContent = s.title || 'Diagram';
    descEl.textContent = s.nodes.filter(n => n.lines.length && !n.style?.activation).slice(0, 12).map(n => n.lines[0]).join(', ');
    svg.setAttribute('aria-label', titleEl.textContent);
    const top = headingHeight(s);
    svg.setAttribute('viewBox', `0 0 ${s.width} ${s.height + top}`);
    svg.setAttribute('width', String(s.width));
    svg.setAttribute('height', String(s.height + top));
    root.setAttribute('transform', `translate(0 ${top})`);
    header.innerHTML = heading(s);
    panel.innerHTML = contractTable(s);
    // focus: everything outside the focused set fades, as in the SVG renderer
    const f = focusSets(s);
    const op = (on: boolean) => (f && !on ? '.28' : '1');
    const dim = (on: boolean, inner: string) => (f && !on ? `<g class="dim">${inner}</g>` : inner);
    groups.innerHTML = fieldInner(s,THEMES[t]) + s.groups.filter(g => !g.style?.frame).map(g => dim(!f || f.groups.has(g.id), groupInner(g))).join('');
    // sequence frames sit above activation bars so their tabs stay readable
    frames.innerHTML = s.groups.filter(g => g.style?.frame).map(g => dim(!f, groupInner(g))).join('');

    const seenN = new Set<string>();
    for (const n of s.nodes) {
      seenN.add(n.id);
      let rec = nodeEls.get(n.id);
      const sig = (n.cell ? t : "") + nodeSig(n), o = op(!f || f.nodes.has(n.id));
      if (!rec) {
        const g = el('g', nodes);
        g.setAttribute('class', 'dn');
        g.dataset.id = n.id;
        rec = { g, sig: '' };
        nodeEls.set(n.id, rec);
        if (ms) { g.style.opacity = '0'; requestAnimationFrame(() => (g.style.opacity = o)); } else g.style.opacity = o;
      } else rec.g.style.opacity = o;
      if (rec.sig !== sig) { rec.g.innerHTML = nodeInner(n,THEMES[t]); rec.sig = sig; }
      if (n.mark) nodes.appendChild(rec.g); // keep nested shapes in paint order
      rec.g.style.transform = `translate(${n.x}px,${n.y}px)`;
    }
    for (const [id, rec] of nodeEls) if (!seenN.has(id)) { rec.g.remove(); nodeEls.delete(id); }

    // edges this update adds, or newly highlights, draw themselves in one after another
    const fresh = ms ? s.edges.filter(e => {
      if (e.band !== undefined || e.style?.lifeline || e.style?.pinline) return false;
      const rec = edgeEls.get(e.id), hl = !!e.style?.highlight;
      return first ? hl : !rec || (hl && !rec.hl);
    }) : [];
    const at = staggerOf(fresh.length), order = new Map(fresh.map((e, i) => [e.id, at(i)]));
    const seenE = new Set<string>();
    for (const e of s.edges) {
      seenE.add(e.id);
      let rec = edgeEls.get(e.id);
      if (!rec) { rec = { g: el('g', edges), l: el('g', labels), sig: '', hl: false }; rec.g.dataset.id = e.id; edgeEls.set(e.id, rec); }
      const sig = JSON.stringify([e.points, e.label, e.line, e.arrow, e.style, e.band, e.description]), d = order.get(e.id);
      if (rec.sig !== sig || d !== undefined) {
        rec.g.innerHTML = d === undefined ? edgeInner(e) : drawInEdge(edgeInner(e), d);
        rec.l.innerHTML = d === undefined ? labelInner(e) : drawInLabel(labelInner(e), d);
        rec.sig = sig;
      }
      rec.hl = !!e.style?.highlight;
      rec.g.style.opacity = rec.l.style.opacity = op(!f || f.edges.has(e.id));
    }
    first = false;
    for (const [id, rec] of edgeEls) if (!seenE.has(id)) { rec.g.remove(); rec.l.remove(); edgeEls.delete(id); }
  };

  update(scene);
  return {
    svg,
    update,
    destroy: () => { svg.remove(); nodeEls.clear(); edgeEls.clear(); },
  };
}

/** Find the node or edge id under a DOM event target (for click/hover handlers). */
export function hit(target: EventTarget | null): string | undefined {
  for (let n = target as Element | null; n; n = n.parentElement) {
    const id = (n as HTMLElement).dataset?.id;
    if (id) return id;
  }
}

export { esc };
