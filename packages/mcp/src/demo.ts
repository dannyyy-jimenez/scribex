import { HLC, commit, diff, emptyDoc, parse, type Commit, type Doc } from '@scribex/core';
import { caption, layout, type Scene } from '@scribex/layout';

// A built-in diagram with a short history, served in the same format as a shared diagram
// (/demo/checkout.scene.json, .log.json, .html), so the docs can show replay without a stored diagram
// that anyone could patch.
const steps: [string, string][] = [
  ['Sketch the checkout path', `title: Checkout service
direction: right
web: Web app | storefront [external]
api: API | auth, routing [api]
orders: Orders | pricing, holds [compute]
db: Postgres | orders [storage]
web -> api: HTTPS
api -> orders
orders -> db`],
  ['Charge cards through the payment provider', `title: Checkout service
direction: right
web: Web app | storefront [external]
api: API | auth, routing [api]
orders: Orders | pricing, holds [compute]
db: Postgres | orders [storage]
pay: Stripe | card charges [external]
web -> api: HTTPS
api -> orders
orders -> db
orders -> pay: charge`],
  ['Cache sessions in Redis', `title: Checkout service
direction: right
web: Web app | storefront [external]
api: API | auth, routing [api]
orders: Orders | pricing, holds [compute]
db: Postgres | orders [storage]
cache: Redis | sessions [storage]
pay: Stripe | card charges [external]
web -> api: HTTPS
api -> orders
api -> cache: session
orders -> db
orders -> pay: charge`],
  ['Retry failed charges from a queue', `title: Checkout service
direction: right
web: Web app | storefront [external]
api: API | auth, routing [api]
orders: Orders | pricing, holds [compute]
db: Postgres | orders [storage]
cache: Redis | sessions [storage]
queue: Queue | charge jobs, retries [infra]
pay: Stripe | card charges [external]
web -> api: HTTPS
api -> orders
api -> cache: session
orders -> db
orders -> queue: enqueue
queue -> pay: charge`],
  ['Email receipts after a charge', `title: Checkout service
direction: right
web: Web app | storefront [external]
api: API | auth, routing [api]
orders: Orders | pricing, holds [compute]
db: Postgres | orders [storage]
cache: Redis | sessions [storage]
queue: Queue | charge jobs, retries [infra]
pay: Stripe | card charges [external]
email: Email | receipts [compute]
web -> api: HTTPS
api -> orders
api -> cache: session
orders -> db
orders -> queue: enqueue
queue -> pay: charge
queue -> email: paid`],
];

interface Demo { log: { key: string; version: string; msg: string }[]; scenes: Scene[]; compared: Scene[] }
let built: Demo | null = null;

function build(): Demo {
  let t = Date.UTC(2026, 11, 1, 9);
  const clock = new HLC('demo', () => (t += 60_000));
  let doc: Doc = emptyDoc(), prev: Scene | undefined;
  const out: Demo = { log: [], scenes: [], compared: [] };
  for (const [msg, source] of steps) {
    const next = parse(source).doc;
    const r: { doc: Doc; commit: Commit } = commit(doc, diff(doc, next), clock, msg);
    const scene = layout(r.doc, { prev });
    const compared: Scene = structuredClone(scene);
    if (out.log.length) caption(compared, r.doc, undefined, doc);
    out.log.push({ key: r.commit.key, version: r.commit.version, msg });
    out.scenes.push(scene);
    out.compared.push(compared);
    doc = r.doc;
    prev = scene;
  }
  return out;
}

export const demos = ['checkout'];

/** body for /demo/<name>.(scene.json|log.json), or null */
export function demoView(name: string, kind: string, at: string | null, compare: boolean): string | null {
  if (!demos.includes(name)) return null;
  built ??= build();
  if (kind === 'log.json') return JSON.stringify(built.log);
  if (kind !== 'scene.json') return null;
  let i = built.log.length - 1;
  if (at) { i = 0; built.log.forEach((c, j) => { if (c.key <= at) i = j; }); }
  return JSON.stringify((compare ? built.compared : built.scenes)[i]);
}
