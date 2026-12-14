// The replay viewer: a timeline of a diagram's versions, drawn by <scribex-diagram> from the same read-only
// links (/d/ID.log.json and /d/ID.scene.json). Served at /d/ID.html with the link's own key, and used by /docs
// for the built-in demo (/demo/checkout). The page holds no data: it fetches with the key in its own URL.

const playIcon = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path class="pl" d="M7 4v16l13-8Z"/><path class="pa" d="M7 5h3v14H7zM14 5h3v14h-3z"/></svg>';
const stepIcon = (d: string) => `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

/** The player markup. `base` is a path such as /demo/checkout; empty means "this page's own path, minus .html". */
export function player(base = '', title = 'Diagram history') {
  return `<div class="replay" data-replay="${base}">
<div class="rbar"><b class="rtitle">${title}</b><div class="rplay"><small class="rpos" aria-live="polite">Loading…</small>
<button class="rback" aria-label="Previous version">${stepIcon('M15 6l-6 6 6 6')}</button>
<button class="rgo" aria-label="Play history">${playIcon}</button>
<button class="rnext" aria-label="Next version">${stepIcon('M9 6l6 6-6 6')}</button></div></div>
<div class="rstage"><scribex-diagram theme="dark"></scribex-diagram></div>
<input class="rscrub" type="range" min="0" max="0" value="0" aria-label="Version">
<ol class="rlog"></ol>
<p class="rnote">Changes in each version are highlighted. <a class="rsvg" href="#">Static SVG</a></p>
</div>`;
}

export const replayStyles = `.replay{border:1px solid var(--rule);border-radius:12px;overflow:hidden;background:#0b0b12;margin-top:24px}
.rbar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 10px 8px 16px;border-bottom:1px solid var(--rule)}
.rtitle{font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rplay{display:flex;align-items:center;gap:6px}.rplay small{font:12px var(--mono);color:var(--muted);margin-right:6px;white-space:nowrap}
.rplay button{width:34px;height:34px;border-radius:8px;border:1px solid var(--rule);background:none;color:var(--ink);display:grid;place-items:center;cursor:pointer}
.rplay .rgo{background:var(--accent);color:#000;border-color:var(--accent)}
.rgo .pa,.replay.playing .rgo .pl{display:none}.replay.playing .rgo .pa{display:inline}
.rstage{padding:20px;min-height:260px;display:grid;place-items:center}
.rstage scribex-diagram{display:block;width:100%}
.rscrub{display:block;width:calc(100% - 32px);margin:0 16px;accent-color:var(--accent)}
.replay .rlog li{margin:0}.rlog{list-style:none;margin:8px 0 0;padding:0 8px 8px;display:grid;gap:2px;counter-reset:v}
.rlog button{width:100%;text-align:left;display:flex;justify-content:flex-start;gap:12px;padding:8px;border:0;border-radius:8px;background:none;color:var(--muted);font:14px/1.4 inherit;cursor:pointer}
.rlog button:before{counter-increment:v;content:"v" counter(v);font:12px/1.65 var(--mono);color:var(--muted);min-width:28px}
.rlog button[aria-current=true]{background:#ffffff0d;color:var(--ink)}.rlog button[aria-current=true]:before{color:var(--accent)}
.replay .rnote{max-width:none;font-size:13px;margin:0;padding:10px 16px 14px;border-top:1px solid var(--rule)}.rnote a{color:var(--accent)}
.rerror{color:#ff9a9a;padding:24px;margin:0}
@media(max-width:640px){.rstage{padding:12px;min-height:0}}`;

/** The viewer page for a shared link (/d/ID.html?k=… or ?exp=…&sig=…), and for /demo/NAME.html. */
export function replayPage(brand: string, styles: string) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer">
<link rel="icon" type="image/svg+xml" href="/icon.svg"><link rel="icon" href="/favicon.ico" sizes="48x48">
<title>Diagram history · Scribex</title>
<style>${styles}${replayStyles}main.view{padding:24px 0 64px}</style></head>
<body><header><div class="wrap bar">${brand}<a href="/docs" class="connect">Docs</a></div></header>
<main class="wrap view">${player()}</main>
<script type="module" src="/scribex-web.js"></script><script type="module" src="/replay.js"></script></body></html>`;
}

const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/**
 * The viewer page a self-hosted Worker serves at /d/ID.html: the same player, with no site around it. `web` and
 * `replay` are the URLs of the <scribex-diagram> script and the player script; `font`, if given, of a Geist woff2.
 */
export function viewerPage(web: string, replay: string, font?: string) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer">
<title>Diagram history</title>
<style>:root{color-scheme:dark;--ink:#f7f7ff;--accent:#bcadff;--muted:#aaaabc;--rule:#282833;--mono:ui-monospace,'SFMono-Regular',Consolas,monospace}
${font ? `@font-face{font-family:Geist;src:url(${JSON.stringify(font)}) format('woff2');font-weight:100 900;font-display:swap}` : ''}
*{box-sizing:border-box}body{margin:0;font:16px/1.6 Geist,system-ui,Arial,sans-serif;color:var(--ink);background:#08090e}
main{max-width:1100px;margin:0 auto;padding:24px 20px 64px}.replay{margin-top:0}
${replayStyles}</style></head>
<body><main>${player()}</main>
<script type="module" src="${escAttr(web)}"></script><script type="module" src="${escAttr(replay)}"></script></body></html>`;
}

/** Client script for every .replay block on a page. */
export const replayScript = `const boxes = document.querySelectorAll('[data-replay]');
for (const box of boxes) setup(box);

async function setup(box) {
  const own = !box.dataset.replay;
  const base = own ? location.pathname.replace(/\\.html$/, '') : box.dataset.replay;
  const params = new URLSearchParams(own ? location.search : '');
  for (const k of ['at', 'compare', 'theme']) params.delete(k);
  const link = (kind, extra = {}) => {
    const u = new URL(base + '.' + kind, location.href);
    for (const [k, v] of params) u.searchParams.set(k, v);
    for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
    return u.href;
  };
  const $ = s => box.querySelector(s);
  const view = $('scribex-diagram'), pos = $('.rpos'), list = $('.rlog'), scrub = $('.rscrub'), title = $('.rtitle');
  const fail = msg => { $('.rstage').innerHTML = '<p class="rerror"></p>'; $('.rstage p').textContent = msg; pos.textContent = ''; };
  let log;
  try {
    const r = await fetch(link('log.json'), { credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!r.ok) return fail(r.status === 404 ? 'This link is invalid, has expired or was revoked.' : 'Could not load the history (HTTP ' + r.status + ').');
    log = await r.json();
  } catch { return fail('Could not load the history.'); }
  if (!log.length) return fail('This diagram has no versions yet.');

  let i = -1, timer = 0;
  scrub.max = String(log.length - 1);
  list.innerHTML = '';
  for (const [n, c] of log.entries()) {
    const li = document.createElement('li'), b = document.createElement('button');
    b.textContent = c.msg || 'Untitled change';
    b.onclick = () => { stop(); show(n); };
    li.append(b); list.append(li);
  }
  view.addEventListener('scribex-load', e => { if (e.detail.scene.title && own) { title.textContent = e.detail.scene.title; document.title = e.detail.scene.title + ' · Scribex'; } });
  view.addEventListener('scribex-error', e => fail(e.detail.message));

  function show(n) {
    n = Math.max(0, Math.min(log.length - 1, n));
    if (n === i) return;
    i = n;
    view.setAttribute('at', log[i].key);
    if (!view.hasAttribute('src')) view.setAttribute('src', link('scene.json', { compare: '1' }));
    pos.textContent = 'v' + (i + 1) + ' of ' + log.length;
    scrub.value = String(i);
    list.querySelectorAll('button').forEach((b, j) => b.setAttribute('aria-current', String(j === i)));
    $('.rsvg').href = link('svg', { at: log[i].key });
  }
  const go = $('.rgo');
  function stop() { clearInterval(timer); timer = 0; box.classList.remove('playing'); go.setAttribute('aria-label', 'Play history'); }
  function play() {
    if (timer) return stop();
    if (i >= log.length - 1) show(0);
    box.classList.add('playing');
    go.setAttribute('aria-label', 'Pause history');
    timer = setInterval(() => { if (i >= log.length - 1) stop(); else show(i + 1); }, 1600);
  }
  $('.rgo').onclick = play;
  $('.rback').onclick = () => { stop(); show(i - 1); };
  $('.rnext').onclick = () => { stop(); show(i + 1); };
  scrub.oninput = () => { stop(); show(Number(scrub.value)); };
  box.addEventListener('keydown', e => {
    if (e.target === scrub) return;
    if (e.key === 'ArrowLeft') { stop(); show(i - 1); }
    if (e.key === 'ArrowRight') { stop(); show(i + 1); }
  });
  show(own ? log.length - 1 : 0);
}
`;
