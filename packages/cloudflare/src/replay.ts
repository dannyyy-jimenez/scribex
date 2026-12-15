// The replay viewer: a timeline of a diagram's versions, drawn by <scribex-diagram> from the same read-only
// links (/d/ID.log.json and /d/ID.scene.json). Served at /d/ID.html with the link's own key, and used by /docs
// for the built-in demo (/demo/checkout). The page holds no data: it fetches with the key in its own URL.

const icon = (d: string, fill = false, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" ${fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'} aria-hidden="true"><path d="${d}"/></svg>`;
const playIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path class="pl" d="M8 5v14l11-7Z"/><path class="pa" d="M7 5h3v14H7zM14 5h3v14h-3z"/></svg>';

/**
 * The player markup: it replays a diagram the way an agent built it. The diagram, a status line with the current
 * step and what it did, round controls, a track with one segment per step and a run log. `base` is a path such as
 * /demo/checkout; empty means "this page's own path, minus .html". `label` is a small caption above the diagram.
 */
export function player(base = '', label = '') {
  return `<div class="replay" data-replay="${base}" tabindex="-1">
${label ? `<div class="rlabel">${label}</div>` : ''}<div class="rstage"><scribex-diagram theme="dark"></scribex-diagram></div>
<div class="rdock"><div class="rnow" aria-live="polite"><span class="rdot" aria-hidden="true"></span><span class="rpos">Loading…</span><span class="rmsg"></span></div>
<a class="rsvg" href="#" target="_blank" rel="noreferrer">SVG</a>
<div class="rplay"><button class="rback" aria-label="Previous step">${icon('M15 6l-6 6 6 6')}</button>
<button class="rgo" aria-label="Play the build">${playIcon}</button>
<button class="rnext" aria-label="Next step">${icon('M9 6l6 6-6 6')}</button></div></div>
<div class="rtrack" role="group" aria-label="Steps"></div>
<ol class="rlog" aria-label="Run log"></ol>
</div>`;
}

/** Run-log icons: done, current, upcoming. Shared with the script. */
const STEP = { done: icon('M5 12.5l4.5 4.5L19 7.5', false, 14), current: icon('M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z', true, 14), next: icon('M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z', false, 14) };

export const replayStyles = `.replay{margin-top:24px;display:grid;gap:14px;outline:none;--rhover:#ffffff0a}
.rlabel{font-size:13px;font-weight:600;color:var(--muted)}
.rstage{display:grid;place-items:center;min-height:240px}.rstage scribex-diagram{display:block;width:100%}
.rdock{display:flex;align-items:center;gap:12px}
.rnow{flex:1;min-width:0;display:flex;align-items:center;gap:10px;font-size:14px}
.rdot{width:8px;height:8px;border-radius:50%;background:var(--accent);flex:none}
.replay.playing .rdot{animation:rpulse 1.2s ease-in-out infinite}
.rpos{font:12px var(--mono);color:var(--muted);white-space:nowrap}
.rmsg{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.replay .rsvg{font-size:12px;color:var(--muted);text-decoration:none}.replay .rsvg:hover{color:var(--accent)}
.rplay{display:flex;align-items:center;gap:2px;flex:none}
.rplay button{width:32px;height:32px;border-radius:50%;border:0;background:none;color:var(--muted);display:grid;place-items:center;cursor:pointer;padding:0}
.rplay button:hover:not(:disabled):not(.rgo){background:var(--rhover);color:var(--ink)}
.rplay button:disabled{opacity:.4;cursor:default}
.rplay .rgo{width:36px;height:36px;background:var(--accent);color:#0b0b12;margin:0 2px}.rplay .rgo:hover{filter:brightness(1.08)}
.rgo .pa,.replay.playing .rgo .pl{display:none}.replay.playing .rgo .pa{display:inline}
.rtrack{display:flex;gap:4px}
.rtrack button{flex:1;height:14px;padding:5px 0;border:0;background:none;cursor:pointer;display:block}
.rtrack i{display:block;height:4px;border-radius:2px;background:var(--rule);overflow:hidden}
.rtrack .done i{background:var(--accent);opacity:.55}
.rtrack .current b{display:block;height:100%;width:100%;background:var(--accent)}
.replay.playing .rtrack .current b{animation:rfill 1600ms linear both}
.replay .rlog li{margin:0;max-width:none}.rlog{list-style:none;margin:0;padding:8px 0 0;display:grid;max-height:240px;overflow:auto;border-top:1px solid var(--rule)}
.rlog button{width:100%;display:flex;align-items:center;gap:10px;padding:6px 8px;border:0;border-radius:6px;background:none;color:var(--muted);font:13px/1.4 inherit;text-align:left;cursor:pointer}
.rlog button:hover{background:var(--rhover)}.rlog svg{flex:none}
.rlog .done{color:var(--ink)}.rlog .done svg,.rlog .current svg{color:var(--accent)}
.rlog .current{color:var(--ink);font-weight:600;background:var(--rhover)}
.rlog .next{opacity:.6}
.rlog small{margin-left:auto;font:11px var(--mono);color:var(--muted);font-weight:400}
.replay button:focus-visible,.rsvg:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.rerror{color:#ff9a9a;padding:24px;margin:0}
@keyframes rfill{from{width:0}to{width:100%}}@keyframes rpulse{50%{opacity:.35;transform:scale(.8)}}
@media(prefers-reduced-motion:reduce){.replay *{animation:none!important}}
@media(max-width:640px){.rstage{min-height:0}.rsvg{display:none}}`;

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
export const replayScript = `const STEP = ${JSON.stringify(STEP)};
const boxes = document.querySelectorAll('[data-replay]');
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
  const view = $('scribex-diagram'), pos = $('.rpos'), msg = $('.rmsg'), list = $('.rlog'), track = $('.rtrack');
  const fail = text => { $('.rstage').innerHTML = '<p class="rerror"></p>'; $('.rstage p').textContent = text; pos.textContent = ''; msg.textContent = ''; };
  let log;
  try {
    const r = await fetch(link('log.json'), { credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!r.ok) return fail(r.status === 404 ? 'This link is invalid, has expired or was revoked.' : 'Could not load the history (HTTP ' + r.status + ').');
    log = await r.json();
  } catch { return fail('Could not load the history.'); }
  if (!log.length) return fail('This diagram has no versions yet.');

  let i = -1, timer = 0;
  const label = n => log[n].msg || 'Untitled change';
  const segs = [], rows = [];
  for (const n of log.keys()) {
    const seg = document.createElement('button');
    seg.setAttribute('aria-label', 'Step ' + (n + 1) + ': ' + label(n));
    seg.append(document.createElement('i'));
    seg.onclick = () => { stop(); show(n); };
    track.append(seg); segs.push(seg);
    const li = document.createElement('li'), b = document.createElement('button'), v = document.createElement('small');
    b.append(document.createElement('span'), label(n));
    v.textContent = 'v' + (n + 1); b.append(v);
    b.onclick = () => { stop(); show(n); };
    li.append(b); list.append(li); rows.push(b);
  }
  view.addEventListener('scribex-load', e => { if (e.detail.scene.title && own) document.title = e.detail.scene.title + ' · Scribex'; });
  view.addEventListener('scribex-error', e => fail(e.detail.message));

  // the current segment fills for one step: a fresh <b> restarts its animation
  function fill() { const cur = segs[i].firstChild; cur.textContent = ''; cur.append(document.createElement('b')); }
  function show(n) {
    n = Math.max(0, Math.min(log.length - 1, n));
    if (n === i) return;
    i = n;
    view.setAttribute('at', log[i].key);
    if (!view.hasAttribute('src')) view.setAttribute('src', link('scene.json', { compare: '1' }));
    pos.textContent = 'Step ' + (i + 1) + ' of ' + log.length;
    msg.textContent = label(i);
    for (const [j, el] of [...segs.entries(), ...rows.entries()]) {
      const state = j < i ? 'done' : j === i ? 'current' : 'next';
      el.className = state;
      if (j === i) el.setAttribute('aria-current', 'step'); else el.removeAttribute('aria-current');
      if (el.tagName === 'BUTTON' && el.parentNode === track) el.firstChild.textContent = '';
    }
    for (const [j, b] of rows.entries()) b.firstChild.innerHTML = STEP[j < i ? 'done' : j === i ? 'current' : 'next'];
    fill();
    $('.rback').disabled = i === 0;
    $('.rnext').disabled = i === log.length - 1;
    $('.rsvg').href = link('svg', { at: log[i].key });
  }
  const go = $('.rgo');
  function stop() { clearInterval(timer); timer = 0; box.classList.remove('playing'); go.setAttribute('aria-label', 'Play the build'); }
  function play() {
    if (timer) return stop();
    if (i >= log.length - 1) show(0);
    box.classList.add('playing');
    go.setAttribute('aria-label', 'Pause');
    fill();
    timer = setInterval(() => { if (i >= log.length - 1) stop(); else show(i + 1); }, 1600);
  }
  go.onclick = play;
  $('.rback').onclick = () => { stop(); show(i - 1); };
  $('.rnext').onclick = () => { stop(); show(i + 1); };
  box.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); stop(); show(i - 1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); stop(); show(i + 1); }
    if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); play(); }
  });
  show(own ? log.length - 1 : 0);
}
`;
