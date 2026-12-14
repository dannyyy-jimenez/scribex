// Intent planning against a running server: three agents' task diagrams, planned over MCP, with privacy and refusals.
//   DGM_TOKENS=alice=<a>,bob=<b> on the server, then: DGM_ALICE=<a> DGM_BOB=<b> node test/plan.e2e.mjs [url]
import { readFileSync } from 'node:fs';
const A = process.env.DGM_ALICE, B = process.env.DGM_BOB;
const U = process.argv[2] ?? 'http://127.0.0.1:8799';
if (!A || !B) { console.error('set DGM_ALICE and DGM_BOB to two tokens from DGM_TOKENS'); process.exit(2); }
let n = 0, failed = 0;
const call = async (tok, name, args) => {
  const r = await fetch(U + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${tok}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name, arguments: args } }) });
  if (r.status !== 200) return `HTTP ${r.status}`;
  const j = await r.json(); return (j.result.isError ? 'ERR ' : '') + j.result.content[0].text;
};
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : detail); };
const src = f => readFileSync(new URL(`../../../examples/intent/${f}.dgm`, import.meta.url), 'utf8');

const list = await (await fetch(U + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${A}` },
  body: '{"jsonrpc":"2.0","id":0,"method":"tools/list"}' })).json();
check('tools/list has diagram_plan', list.result.tools.some(t => t.name === 'diagram_plan'));

// the spec and three agents' task diagrams, stored in parallel
const made = await Promise.all(['spec', 'promo', 'gift', 'receipt'].map(f => call(A, 'diagram_create', { source: src(f) })));
const ids = made.map(t => /id: (\S+)/.exec(t)?.[1]);
check('spec and three task diagrams stored', ids.every(Boolean), made.join('\n'));
const plan = await call(A, 'diagram_plan', { ids });
check('plan: two waves, two agents first', plan.includes('3 tasks in 2 waves; up to 2 agents at once\nwave 1: gift, promo\nwave 2: receipt\nready now: gift, promo'), plan);
const map = plan.split('plan map (diagram_create this source to share it):\n')[1] ?? '';
const shared = await call(A, 'diagram_create', { source: map });
const svgUrl = /\nsvg: (\S+)/.exec(shared)?.[1];
// the link names the public site; fetch the same path from the server under test
const svg = svgUrl ? await (await fetch(U + new URL(svgUrl).pathname + new URL(svgUrl).search)).text() : '';
check('plan map stores and renders', svg.includes('Wave 1 · 2 agents in parallel'), shared);
check('done opens wave 2', (await call(A, 'diagram_plan', { ids, done: ['promo', 'gift'] })).includes('ready now: receipt'));

// an agent patches promo to wait for receipt: the plan refuses with the loop
await call(A, 'diagram_patch', { id: ids[1], patch: 'needs: receipt' });
const loop = await call(A, 'diagram_plan', { ids });
check('cycle refused', /^ERR this split is not safe to hand to parallel agents yet \(1 problem\):\n- cycle: /.test(loop), loop);
await call(A, 'diagram_patch', { id: ids[1], patch: '- needs' });
check('fixed again', !(await call(A, 'diagram_plan', { ids })).startsWith('ERR'));

// another agent drops promo from receipt's needs: the planner sees the call to promo in the diagram
await call(A, 'diagram_patch', { id: ids[3], patch: 'needs: gift' });
const hidden = await call(A, 'diagram_plan', { ids });
check('hidden dependency refused', hidden.includes('receipt uses src/promo.ts, which promo changes: add needs: promo to receipt'), hidden);

check('another user cannot plan with these diagrams', (await call(B, 'diagram_plan', { ids })) === `ERR no diagram '${ids[0]}'`);
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
