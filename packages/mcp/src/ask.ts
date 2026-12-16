// The landing page's "ask the diagram" demo: real diagram_query answers on a small system, each drawn with focus.
import { parse, query, impact, path, cycles, type Doc } from '@scribex/core';
import { layout, type Scene } from '@scribex/layout';
import { renderSvg } from '@scribex/render-svg';

export const system = `direction: down

users: Shoppers | web, mobile [external]
gw: Gateway | routing, TLS [api]
auth: Auth | sessions, tokens [api]
group svc: Services [compute] {
  shop: Storefront | pages, search [compute]
  orders: Orders | checkout [compute]
  pay: Payments | charges [compute]
  stock: Inventory | holds [compute]
}
group data: Data [storage] {
  pg: Postgres | orders, stock [storage]
  cache: Redis | sessions [storage]
}

users -> gw
gw -> auth, shop, orders
auth -> cache
shop -> orders -> pay
orders -> stock -> orders
stock -> pg
orders -> pg
pay -> pg`;

export interface Ask { id: string; question: string; call: string; answer: string; svg: string }

function draw(doc: Doc, base: Scene, nodes: string[], hops: [string, string][]): string {
  const d: Doc = { ...doc, meta: { ...doc.meta, focus: nodes.join(', ') } };
  const scene = layout(d, { prev: base, reading: false });
  const on = new Set(hops.map(([a, b]) => a + '>' + b));
  for (const e of scene.edges) if (on.has(e.from + '>' + e.to)) e.style = { ...e.style, highlight: 'true' };
  return renderSvg(scene, { theme: 'dark', background: false, animate: true });
}

/** Edges whose ends are both in `set`, for highlighting the part of the graph an answer covers. */
const inside = (doc: Doc, set: Set<string>) =>
  [...doc.edges.values()].filter(e => set.has(e.from) && set.has(e.to)).map(e => [e.from, e.to] as [string, string]);

export function asks(): { overview: string; asks: Ask[] } {
  const doc = parse(system).doc;
  const base = layout(doc, { reading: false });
  const overview = renderSvg(base, { theme: 'dark', background: false });

  const hit = [...impact(doc, ['pg']).keys()];
  const route = path(doc, ['users'], ['pg'], { avoid: ['auth'] }) ?? [];
  const routeNodes = route.length ? [route[0].from, ...route.map(h => h.to)] : [];
  const loops = cycles(doc);
  const loopNodes = loops.flat();

  const ask = (id: string, question: string, call: string, q: Parameters<typeof query>[1], nodes: string[], hops: [string, string][]): Ask =>
    ({ id, question, call, answer: query(doc, q).trimEnd(), svg: draw(doc, base, nodes, hops) });

  return {
    overview,
    asks: [
      ask('impact', 'What breaks if Postgres goes down?', 'op: impact, nodes: [pg]',
        { op: 'impact', nodes: ['pg'] }, ['pg', ...hit], inside(doc, new Set(['pg', ...hit]))),
      ask('route', 'Can a shopper reach Postgres without passing Auth?', 'op: path, from: [users], to: [pg], avoid: [auth]',
        { op: 'path', from: ['users'], to: ['pg'], avoid: ['auth'] }, routeNodes, route.map(h => [h.from, h.to])),
      ask('loops', 'Are there any dependency loops?', 'op: cycles',
        { op: 'cycles' }, loopNodes, inside(doc, new Set(loopNodes))),
    ],
  };
}
