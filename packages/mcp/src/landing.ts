import { editDemo } from './edits.ts';
import { agentsSection } from './agents.ts';
import { structureBenchmark } from './benchmarks.ts';
import { codeDiagram } from './code.ts';
import { intentPlan } from './intent.ts';
import { showcase } from './gallery.ts';
import { parse } from '@scribex/core';
import { layout } from '@scribex/layout';
import { renderSvg } from '@scribex/render-svg';
import { styles } from './styles.ts';
import { controls } from './controls.ts';
import { asks } from './ask.ts';
import { docPage, docStyles } from './docs.ts';
import { guidePage, sampleHtml } from './guide.ts';
import { replayPage, replayScript, replayStyles } from '@scribex/cloudflare/toolkit';
import { demoView } from './demo.ts';
import { humanLoop, interop, layoutBenchmark, start } from './sections.ts';

export const example = `type: sequence

web: Checkout | Cart [external]
api: Orders API | Create [api]
db: Database | Orders [storage]

web -> api: submit(order)
api -> db: save(order)
db -.-> api: orderId
api -.-> web: 201 Created`;

const paths = {
  zoom: 'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  external: 'M5 19 19 5M6 5h13v13',
  code: 'M7 7l-5 5 5 5m10-10 5 5-5 5m-3-14-4 18',
  copy: 'M9 9h12v12H9zM5 15H3V3h12v2',
  diagram: 'M8 2h8v6H8zM2 16h7v6H2zM15 16h7v6h-7zM12 8v4m-7 4v-4h14v4',
  play: 'M7 4v16l13-8Z', pause:'M7 5h2v14H7zM15 5h2v14h-2z',
  next:'M9 6l6 6-6 6', back:'M15 6l-6 6 6 6',
  menu:'M3 7h18M3 17h18',
  plug:'M12 22v-5M8 3v5m8-5v5M4 8h16M6 8v3a6 6 0 0 0 12 0V8',
};
function icon(key: keyof typeof paths) {
  return `<svg width="18" height="18" viewBox="0 0 24 24" fill="${key==='play'||key==='pause'?'currentColor':'none'}" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[key]}"/></svg>`;
}
// Drawn wordmark: monoline letters on the original mark's grid (stroke 3.5, round ends, radius-6 corners).
const wordmark = `<svg viewBox="0 0 115 32" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Scribex"><path transform="translate(2 0)" d="M14 4H6a6 6 0 0 0 0 12h2a6 6 0 0 1 0 12H0"/><path transform="translate(21.5 0)" d="M13 12H6a6 6 0 0 0-6 6v4a6 6 0 0 0 6 6h7"/><path transform="translate(40.0 0)" d="M0 28V18a6 6 0 0 1 6-6h4"/><path transform="translate(55.5 0)" d="M0 12v16M0 5.5v0"/><path transform="translate(61.0 0)" d="M0 4v24h6a8 8 0 0 0 0-16H0"/><path transform="translate(80.5 0)" d="M0 20h14v-2a6 6 0 0 0-6-6H6a6 6 0 0 0-6 6v4a6 6 0 0 0 6 6h8"/><path transform="translate(100.0 0)" d="M0 12l13 16M13 12L0 28"/></svg>`;
export const brand = `<a class="brand" href="#top">${wordmark}</a>`;
const github = 'https://github.com/dannyyy-jimenez/scribex';
const githubMark = `<svg width="17" height="17" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.39v-1.49c-2.23.49-2.7-.94-2.7-.94-.37-.93-.89-1.17-.89-1.17-.73-.5.06-.49.06-.49.8.06 1.22.83 1.22.83.71 1.23 1.87.87 2.33.66.07-.52.28-.87.5-1.07-1.78-.2-3.65-.89-3.65-3.96 0-.88.32-1.59.83-2.15-.08-.2-.36-1.02.08-2.12 0 0 .68-.22 2.2.82a7.7 7.7 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.52.56.83 1.27.83 2.15 0 3.08-1.88 3.75-3.66 3.95.29.25.55.74.55 1.49v2.19c0 .22.15.46.56.38A8 8 0 0 0 8 0Z"/></svg>`;
function highlight(line:string) {
  const parts = line.split(': ');
  if (parts.length < 2) return '';
  const key = parts[0].replace(/(-\.->|->)/,'<b>$1</b>');
  return `<em>${key}</em>: ${parts[1].replace(/(\[.*\])/,'<i>$1</i>')}`;
}

const esc = (t: string) => t.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

const description = 'A diffing engine for diagrams. Agents send small patches, people see exactly what changed, and any version can be replayed or handed to the next agent.';

function buildPage() {
  const diagram = renderSvg(layout(parse(example).doc), {theme:'dark', background:false, sequenceSteps:true});
  const demo = asks();
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" type="image/svg+xml" href="/scribex.svg">
<link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<title>Scribex — Human in the loop</title>
<meta name="description" content="${description}">
<link rel="canonical" href="https://scribex.dev/">
<meta property="og:type" content="website"><meta property="og:site_name" content="Scribex"><meta property="og:url" content="https://scribex.dev/">
<meta property="og:title" content="Scribex — Human in the loop"><meta property="og:description" content="${description}">
<meta property="og:image" content="https://scribex.dev/og.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Scribex: Human in the loop. A diffing engine for diagrams.">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="Scribex — Human in the loop">
<meta name="twitter:description" content="${description}"><meta name="twitter:image" content="https://scribex.dev/og.png">
<style>${styles}</style></head>
<body id="top">
<header><div class="wrap bar">${brand}
<nav id="nav"><a href="#syntax">Syntax</a><a href="#code">Code</a><a href="#plan">Plan</a><a href="#diff">Diff</a><a href="#agents">Agents</a><a href="#review">Review</a><a href="#ask">Ask</a><a href="#examples">Examples</a><a href="#benchmarks">Benchmarks</a><a href="#mcp">Get started</a><a href="/docs">Docs</a></nav>
<a href="#mcp" class="connect">${icon('plug')} Connect MCP</a>
<button id="menu" aria-label="Navigation" aria-controls="nav" aria-expanded="false">${icon('menu')}</button></div></header>
<main>
<section class="hero" aria-label="Introduction">
<div class="wrap intro">
<div class="title">
<div class="kicker"><span></span>Diagrams as code · built for parallel agents</div>
<h1>Human in<br><em>the loop.</em></h1>
<p>A diffing engine for diagrams, built to put as many agents to work at once as a plan allows. Split an intent into diagrams with no cycles and a check each, hand every wave out in parallel, and see exactly what each agent changed.</p>
<div class="actions"><a class="btn primary" href="#diff">See a diff ${icon('arrow')}</a><a class="btn" href="${github}">${githubMark}GitHub</a></div>
</div>
<div class="field" aria-hidden="true"><img id="loop" width="1600" height="1400" src="/loop.webp" alt="" fetchpriority="high"></div>
</div></section>
<div class="wrap">
<section class="story" id="workflow">
<div><div class="eyebrow">01 / Syntax</div><h2>Meaning in, <em>layout out</em></h2></div>
<p>The source names components and calls. The engine places and routes everything, the same way in the browser, the CLI and Workers. Step through each call, or <a class="inline" href="#agents">see how agents patch and query it</a>.</p>
</section>
<section class="demo" id="syntax" aria-label="Scribex syntax and interactive sequence diagram">
<div class="source"><div class="toolbar"><b>${icon('code')} checkout.dgm</b><button data-copy="source" data-copied="Source copied" aria-label="Copy diagram source" title="Copy diagram source">${icon('copy')}</button></div>
<pre id="source">${example.split('\n').map(l=>'<span>'+highlight(l)+'</span>').join('\n')}</pre></div>
<div class="preview"><div class="toolbar"><b>${icon('diagram')} Diagram</b>
<div class="player"><small id="position" aria-live="polite">Overview</small>
<button id="back" aria-label="Previous step">${icon('back')}</button>
<button id="play" aria-label="Play sequence">${icon('play')}${icon('pause')}</button>
<button id="next" aria-label="Next step">${icon('next')}</button><button id="zoom" aria-label="Enlarge diagram" aria-pressed="false" title="Toggle diagram size">${icon('zoom')}</button></div></div>
<div id="scene" tabindex="0" role="group" aria-label="Checkout walkthrough. Space to play, left and right arrows to step.">${diagram}</div></div></section>
<p class="caption">Declare participants with <code>id: Name | detail [role]</code>. Use <code>-></code> for a call and <code>-.-></code> for a reply. Select a message line to trace it.</p>
${codeDiagram(icon)}
${intentPlan(icon)}
${editDemo()}
${agentsSection(icon)}
${humanLoop()}
<section class="block" id="ask"><div class="eyebrow">07 / Ask · diagram_query</div><h2>Ask, <em>don’t read</em></h2>
<p class="lead">Each answer below is the tool’s real output for this diagram. An agent gets a few lines back instead of reading every edge and tracing them in its head.</p>
<div class="ask">
<div class="questions" role="group" aria-label="Example questions">${demo.asks.map((a,i)=>`<button class="q" data-ask="${a.id}" aria-pressed="${i===0}">${a.question}</button>`).join('')}</div>
<div class="answer">${demo.asks.map((a,i)=>`<div class="reply" data-reply="${a.id}"${i?' hidden':''}><div class="toolbar"><b>${icon('code')} diagram_query</b><small>${esc(a.call)}</small></div><pre>${a.answer.split('\n').map((l,j)=>`<span class="al" style="--i:${j}">${esc(l)}</span>`).join('')}</pre></div>`).join('')}</div>
<div class="preview qscene" aria-label="Storefront diagram with the answer in focus">${demo.asks.map((a,i)=>`<div class="view" data-qview="${a.id}"${i?' hidden':''}>${a.svg}</div>`).join('')}</div>
</div></section>
${showcase()}
${interop()}
<section class="block" id="benchmarks">
${structureBenchmark()}
${layoutBenchmark()}</section>
${start(icon)}
</div></main><footer class="wrap">${brand}<a href="/docs">Docs</a><a href="/benchmarks">Benchmarks</a><a class="repo" href="${github}" aria-label="Scribex on GitHub" title="Scribex on GitHub">${githubMark}</a><a href="#top">Back to top ↑</a></footer>
<div id="notice" role="status"></div><script src="/landing.js"></script></body></html>`;
}

let page: string | undefined;
export function landing(req: Request, script: boolean, shared: boolean) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, {status:405,headers:{allow:'GET, HEAD'}});
  const body = script ? controls : (page ??= buildPage()).replace('<p id="access"></p>',shared
    ? '<p id="access">This benchmark server allows shared anonymous access. Use synthetic examples only.</p>' : '');
  return respond(req, body, script);
}

/** A benchmark write-up page, or undefined when the path is not one. */
export function benchmarkDoc(req: Request, pathname: string): Response | undefined {
  const body = docPage(pathname, home);
  if (body === undefined) return undefined;
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, {status:405,headers:{allow:'GET, HEAD'}});
  return respond(req, body, false);
}

const home = brand.replace('href="#top"', 'href="/"');

/** pages that fetch read-only data from this origin: the docs, the sample and the replay viewer */
// Cloudflare Web Analytics injects beacon.min.js and posts to cloudflareinsights.com. Without these
// hosts the beacon is blocked by script-src/connect-src and the console fills with CSP errors.
const INSIGHTS = "https://static.cloudflareinsights.com";
const INSIGHTS_CONNECT = "https://cloudflareinsights.com https://static.cloudflareinsights.com";
const PAGE_CSP = `default-src 'none'; script-src 'self' ${INSIGHTS}; style-src 'unsafe-inline'; connect-src 'self' ${INSIGHTS_CONNECT}; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'none'`;
let guide: string | undefined, viewer: string | undefined;

/** /docs, /docs/sample.html, /replay.js, /demo/NAME.(html|scene.json|log.json) and /d/ID.html; undefined when not one */
export async function sitePage(req: Request, url: URL): Promise<Response | undefined> {
  const p = url.pathname;
  const page = (body: string, headers: Record<string, string>) => req.method === 'GET' || req.method === 'HEAD'
    ? new Response(req.method === 'HEAD' ? null : body, { headers: { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...headers } })
    : new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
  const html = 'text/html; charset=utf-8';
  if (p === '/docs' || p === '/docs/') return page(guide ??= guidePage(home, styles, docStyles, replayStyles), { 'content-type': html, 'content-security-policy': PAGE_CSP + "; frame-ancestors 'none'" });
  if (p === '/replay.js') return page(replayScript, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=300' });
  if (p === '/docs/sample.html') {
    // the sample is meant to be copied, so its script is inline: allow exactly that script by hash
    const body = sampleHtml(url.origin);
    const inline = /<script type="module">([\s\S]*?)<\/script>/.exec(body)![1];
    const hash = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(inline)))));
    return page(body, { 'content-type': html, 'content-security-policy': PAGE_CSP.replace("script-src 'self'", `script-src 'self' ${url.origin} 'sha256-${hash}'`).replace("connect-src 'self'", `connect-src 'self' ${url.origin}`) + "; frame-ancestors 'none'" });
  }
  const viewerPage = () => page(viewer ??= replayPage(home, styles), { 'content-type': html, 'content-security-policy': PAGE_CSP + '; frame-ancestors *',
    'cache-control': 'private, no-cache', 'x-robots-tag': 'noindex, nofollow' });
  if (/^\/d\/[\w-]{16,64}\.html$/.test(p)) return viewerPage();
  const d = /^\/demo\/([\w-]+)\.(html|scene\.json|log\.json)$/.exec(p);
  if (d) {
    if (d[2] === 'html') return demoView(d[1], 'log.json', null, false) ? viewerPage() : undefined;
    const body = demoView(d[1], d[2], url.searchParams.get('at'), url.searchParams.get('compare') === '1');
    if (!body) return undefined;
    return page(body, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=300' });
  }
  return undefined;
}

function respond(req: Request, body: string, script: boolean) {
  return new Response(req.method === 'HEAD' ? null : body, { headers: {
    'content-type': (script ? 'text/javascript' : 'text/html')+'; charset=utf-8',
    'content-security-policy': `default-src 'none'; script-src 'self' ${INSIGHTS}; style-src 'unsafe-inline'; connect-src 'self' ${INSIGHTS_CONNECT}; font-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`,
    'x-content-type-options': 'nosniff', 'referrer-policy':'no-referrer',
  }});
}
