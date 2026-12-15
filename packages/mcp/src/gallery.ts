import { parse } from '@scribex/core';
import { layout } from '@scribex/layout';
import { renderSvg } from '@scribex/render-svg';

const costs = `group compute: Compute [compute] {
  jobs: Workers [value=780]
  api: API [value=450]
  search: Search [value=320]
}
group data: Storage [storage] {
  db: Postgres [value=1200]
  cache: Redis [value=320]
  backup: Backup [value=250]
}`;

const incidents = [
  ['Search', 2, 3, 4, 3, 5, 3, 2],
  ['Checkout', 3, 4, 6, 12, 15, 7, 4],
  ['Payments', 4, 6, 9, 18, 24, 12, 5],
  ['Tickets', 2, 2, 3, 6, 8, 4, 3],
  ['Login', 1, 2, 1, 2, 3, 2, 1],
  ['Email', 3, 3, 4, 3, 4, 3, 2],
] as const;

export const gallery = [
  { id:'heat', name:'Heatmap', question:'Where did failures peak?', answer:'At 14:00 UTC, 24 of every 1,000 payment requests failed. Checkout errors climbed at the same time. The two rows suggest where to investigate first.',
    source:['type: heatmap','title: Failures per 1,000 requests · UTC',...incidents.flatMap(([label,...values],r)=>
      values.map((value,i)=>`r${r}c${i}: ${label} [column="${10+i}:00", value=${value}]`))].join('\n') },
  { id:'flow', name:'Sankey', question:'Where do requests go?', answer:'Of 1,000 requests per second, 710 reach the service, 250 hit the cache and 40 fail. Follow the width of each stream.',
    source:`type: sankey
web: Web [api]
mobile: Mobile [compute]
gateway: Gateway [infra]
ok: Served [compute]
cached: Cached [storage]
error: Failed [error]
web -> gateway [value=600]
mobile -> gateway [value=400]
gateway -> ok [value=710, compute]
gateway -> cached [value=250, storage]
gateway -> error [value=40, error]` },
  { id:'release', name:'Architecture', question:'Which teams can start together?', answer:'Once the response contract is agreed, API, web and mobile can build independently. The integration check needs all three outputs.',
    source:`direction: right
contract: Contract | Event status [infra]
api: API | Return status [api]
web: Web | Ticket history [compute]
app: Mobile | Ticket history [compute]
check: Integration | Verify all clients [storage]
contract -> api -> check
contract -> web -> check
contract -> app -> check` },
  { id:'bubbles', name:'Bubbles', question:'Which service costs the most?', answer:'Postgres costs $1,200 per month. Circle area encodes spend on the same scale across both groups. Compare this with the treemap.',
    source:'type: bubbles\n'+costs },
  { id:'treemap', name:'Treemap', question:'Which group spends more?', answer:'Storage totals $1,770 per month against $1,550 for compute. The rectangles show how each service contributes to its group.',
    source:'type: treemap\n'+costs },
  { id:'groups', name:'Sunburst', question:'What makes up storage spend?', answer:'Read from the center out. Postgres accounts for about 68% of the $1,770 storage budget. Redis and backups share the remainder.',
    source:'type: sunburst\n'+costs },
  { id:'network', name:'Network', question:'What connects billing to email?', answer:'Follow the links from Billing through Orders and Queue to Email. These links describe connectivity. They carry no timing or direction.',
    source:`type: force
orders: Orders [compute]
cart: Cart [api]
billing: Billing [compute]
stock: Stock [storage]
queue: Queue [infra]
email: Email [compute]
ledger: Ledger [storage]
cart -- orders
orders -- billing
orders -- stock
orders -- queue
queue -- email
billing -- ledger` },
];

const images = new Map<string,string>();
export function galleryImage(path:string) {
  const item = gallery.find(g => path === '/examples/'+g.id+'.svg');
  if (!item) return new Response('Not found',{status:404});
  if (!images.has(path)) images.set(path,renderSvg(layout(parse(item.source).doc),{theme:'dark'}));
  return new Response(images.get(path),{headers:{
    'content-type':'image/svg+xml; charset=utf-8','cache-control':'public, max-age=300',
    'content-security-policy':"default-src 'none'; style-src 'unsafe-inline'",
  }});
}

export function showcase() {
  return `<section class="block" id="examples">
<div class="eyebrow">08 / Examples · Illustrative data</div>
<h2>What do you need to <em>see?</em></h2>
<div class="choices" role="group" aria-label="Choose a diagram">${gallery.map((g,i)=>
  `<button data-view="${g.id}" aria-pressed="${!i}">${g.name}</button>`).join('')}</div>
<div aria-live="polite">${gallery.map((g,i)=>`<div class="sample" id="sample-${g.id}" ${i?'hidden':''}>
<div class="art"><a href="/examples/${g.id}.svg" target="_blank" rel="noopener"><img loading="lazy" src="/examples/${g.id}.svg" alt="${g.name} · ${g.answer}"></a></div>
<div><h3>${g.question}</h3><p>${g.answer}</p>
<a class="link" href="/examples/${g.id}.svg" target="_blank" rel="noopener">Open full SVG ↗</a>
<details><summary>View Scribex source</summary><pre id="src-${g.id}">${g.source.replaceAll('&','&amp;').replaceAll('<','&lt;')}</pre><button data-copy="src-${g.id}" data-copied="Source copied">Copy source</button></details></div>
</div>`).join('')}</div></section>`;
}
