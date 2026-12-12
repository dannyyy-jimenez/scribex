// Access-control checks against a running server with two users in DGM_TOKENS:
//   DGM_TOKENS=alice=<a>,bob=<b> in .dev.vars, then: DGM_ALICE=<a> DGM_BOB=<b> node test/access.e2e.mjs [url]
const A = process.env.DGM_ALICE, B = process.env.DGM_BOB;
const U = process.argv[2] ?? 'http://127.0.0.1:8799';
if (!A || !B) { console.error('set DGM_ALICE and DGM_BOB to two tokens from DGM_TOKENS'); process.exit(2); }
let n = 0;
const call = async (tok, name, args) => {
  const r = await fetch(U + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name, arguments: args } }) });
  if (r.status !== 200) return `HTTP ${r.status}`;
  const j = await r.json(); return (j.result.isError ? 'ERR ' : '') + j.result.content[0].text;
};
const get = async (path, h = {}) => (await fetch(U + path, { headers: h })).status;
let failed = 0;
const check = (name, ok) => { if (!ok) failed++; console.log(ok ? "PASS" : "FAIL", name); };

check('no token -> 401', (await call(null, 'diagram_check', { source: 'a' })) === 'HTTP 401');
check('wrong token -> 401', (await call('x'.repeat(48), 'diagram_check', { source: 'a' })) === 'HTTP 401');
const c = await call(A, 'diagram_create', { source: 'api: API [api]\ndb: DB [db]\napi -> db' });
const id = /id: (\S+)/.exec(c)[1];
check(`id is 22 chars base64url (${id})`, /^[\w-]{22}$/.test(id));
const signed = /view \(anyone with this link\): \S+(\/d\/\S+)/.exec(c)[1];
check('create returns an expiring signed link', /exp=\d+&sig=/.test(signed) && c.includes('expires:'));
check('signed link works', (await get(signed)) === 200);
check('tampered signature -> 404', (await get(signed.replace(/sig=(.)/, (m, ch) => 'sig=' + (ch === 'A' ? 'B' : 'A')))) === 404);
check('extended expiry with old sig -> 404', (await get(signed.replace(/exp=(\d+)/, (m, e) => 'exp=' + (+e + 86400)))) === 404);
check('no key -> 404', (await get(`/d/${id}.svg`)) === 404);
check('bob read -> same as missing', (await call(B, 'diagram_read', { id })) === `ERR no diagram '${id}'`);
check('bob patch -> same as missing', (await call(B, 'diagram_patch', { id, patch: '+ evil' })) === `ERR no diagram '${id}'`);
check('bob share -> same as missing', (await call(B, 'diagram_share', { id })) === `ERR no diagram '${id}'`);
check('bob history/at -> same as missing', (await call(B, 'diagram_history', { id })).startsWith('ERR no diagram') && (await call(B, 'diagram_at', { id, key: 'z' })).startsWith('ERR no diagram'));
check('nonexistent -> same message', (await call(A, 'diagram_read', { id: 'AAAAAAAAAAAAAAAAAAAAAA' })) === "ERR no diagram 'AAAAAAAAAAAAAAAAAAAAAA'");
check('alice read works', (await call(A, 'diagram_read', { id })).startsWith('version:'));
check('owner GET with bearer', (await get(`/d/${id}.svg`, { authorization: `Bearer ${A}` })) === 200);
check('bob GET with bearer -> 404', (await get(`/d/${id}.svg`, { authorization: `Bearer ${B}` })) === 404);
const perm = /(\/d\/\S+\.svg\?k=\S+)/.exec(await call(A, 'diagram_share', { id, action: 'link' }))[1];
check('permanent link works (svg, scene, excalidraw)', (await get(perm)) === 200 && (await get(perm.replace('.svg', '.scene.json'))) === 200 && (await get(perm.replace('.svg', '.excalidraw'))) === 200);
const r = await fetch(U + perm);
check('hardened headers', r.headers.get('referrer-policy') === 'no-referrer' && r.headers.get('x-robots-tag')?.includes('noindex') && r.headers.get('content-security-policy')?.includes("default-src 'none'"));
check("key doesn't open another diagram", await (async () => {
  const c2 = await call(A, 'diagram_create', { source: 'x' }); const id2 = /id: (\S+)/.exec(c2)[1];
  return (await get(perm.replace(id, id2))) === 404;
})());
const short = /(\/d\/\S+)/.exec(await call(A, 'diagram_share', { id, ttl: 1 }))[1];
await new Promise(r => setTimeout(r, 2100));
check('expired link -> 404', (await get(short)) === 404);
await call(A, 'diagram_share', { id, action: 'rotate' });
check('rotate kills old permanent + signed links', (await get(perm)) === 404 && (await get(signed)) === 404);
const perm2 = /(\/d\/\S+\.svg\?k=\S+)/.exec(await call(A, 'diagram_share', { id }))[1];
check('new link works', (await get(perm2)) === 200);
check('revoke', (await call(A, 'diagram_share', { id, action: 'revoke' })).includes('revoked') && (await get(perm2)) === 404);
check('rotate after revoke re-enables', (await call(A, 'diagram_share', { id, action: 'rotate' })).includes('?k='));
if (failed) process.exit(1);
