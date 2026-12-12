// Seed a diagram with some history on a running dgm MCP server and print the demo URL.
//   DGM_TOKEN=<token> node packages/web/demo/seed.mjs http://127.0.0.1:8799 [demo base URL]
const [api = 'http://127.0.0.1:8799', demo = 'http://127.0.0.1:8800/demo/index.html'] = process.argv.slice(2);
const token = process.env.DGM_TOKEN;
let n = 0;
async function call(name, args) {
  const r = await fetch(`${api}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name, arguments: args } }),
  });
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  const j = await r.json();
  if (j.result?.isError) throw new Error(`${name}: ${j.result.content[0].text}`);
  return j.result.content[0].text;
}
const created = await call('diagram_create', { source: `title: Checkout service
direction: down
web: Web App | Next.js storefront [external]
api: API Gateway | auth, rate limits, routing [api]
orders: Order Service | pricing, inventory holds [compute]
db: Postgres | orders, products [storage]
web -> api: HTTPS
api -> orders
orders -> db` });
const id = /id: (\S+)/.exec(created)[1];
const steps = [
  ['add catalog and cache', '+ catalog: Catalog Service | products, search index [compute]\n+ cache: Redis | sessions, hot reads [storage]\n+ api -> catalog\n+ catalog -> db, cache'],
  ['publish order events', '+ queue: Kafka | order events [infra]\n+ email: Email Worker | receipts [compute]\n+ orders -> queue: OrderPlaced\n+ queue -> email'],
  ['group the order path', '+ group core: Order path [compute] {\n  orders\n  db\n}'],
  ['annotate limits and storage', '+ note on api: 600 req/min per key; 429 above\n+ note on db: p99 write 12 ms. Single primary, two replicas'],
  ['highlight the write path', '~ orders -> db [highlight]\n~ group core: Order path [compute, highlight]'],
];
for (const [msg, patch] of steps) await call('diagram_patch', { id, patch, message: msg });
const link = await call('diagram_share', { id, action: 'link' });
const k = /k=([\w-]+)/.exec(link)[1];
console.log(JSON.stringify({ id, k, url: `${demo}?api=${encodeURIComponent(api)}&id=${id}&k=${k}` }));
