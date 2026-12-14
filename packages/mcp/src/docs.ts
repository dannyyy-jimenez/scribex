// Serves the benchmark write-ups from docs/ as pages on the site, with a small Markdown renderer
// (headings, paragraphs, lists, tables, code, links, emphasis: what those docs use).
import { docs } from './docs.gen.ts';
import { styles } from './styles.ts';
import { figureFor, chartStyles } from './charts.ts';

/** Site route for each served doc, keyed by its path under docs/. */
export const routes: Record<string, string> = Object.fromEntries(Object.keys(docs).map(file => [file, routeFor(file)]));
function routeFor(file: string) {
  if (file === 'structure-bench.md') return '/benchmarks/structure';
  if (file === 'tokens.md') return '/benchmarks/tokens';
  if (file === 'bench.md') return '/benchmarks/layout';
  const run = /^structure-bench\/([\w-]+)\/README\.md$/.exec(file);
  if (run) return '/benchmarks/structure/' + run[1];
  throw new Error('no route for ' + file);
}
const byRoute = new Map(Object.entries(routes).map(([file, route]) => [route, file]));

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function resolve(from: string, href: string) {
  const parts = from.split('/').slice(0, -1);
  for (const p of href.split('/')) {
    if (p === '..') parts.pop(); else if (p && p !== '.') parts.push(p);
  }
  const path = parts.join('/');
  return routes[path] ?? routes[path + '/README.md'] ?? routes[path.replace(/\/$/, '') + '/README.md'];
}

function inline(text: string, file: string): string {
  const code: string[] = [];
  let s = text.replace(/`([^`]+)`/g, (_, c) => `\u0000${code.push(c) - 1}\u0000`);
  s = esc(s);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, href: string) => {
    const unescaped = href.replace(/&amp;/g, '&');
    const target = /^https?:\/\//.test(unescaped) ? unescaped : resolve(file, unescaped);
    return target ? `<a href="${esc(target)}">${label}</a>` : label;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => {
    const c = code[+i];
    const route = /\.md$|^structure-bench\//.test(c) ? resolve(file, c) : undefined;
    return route ? `<a href="${route}"><code>${esc(c)}</code></a>` : `<code>${esc(c)}</code>`;
  });
}

export function markdown(source: string, file = ''): string {
  const lines = source.split('\n');
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const h = /^(#{1,4}) (.*)$/.exec(line);
    if (h) { out.push(`<h${h[1].length}>${inline(h[2], file)}</h${h[1].length}>`); i++; continue; }
    if (line.startsWith('```')) {
      const body: string[] = [];
      for (i++; i < lines.length && !lines[i].startsWith('```'); i++) body.push(lines[i]);
      i++;
      out.push(`<pre><code>${esc(body.join('\n'))}</code></pre>`);
      continue;
    }
    if (line.startsWith('|')) {
      const rows: string[] = [];
      for (; i < lines.length && lines[i].startsWith('|'); i++) rows.push(lines[i]);
      const cells = (r: string) => r.replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const align = cells(rows[1] ?? '').map(c => c.endsWith(':') ? ' class="r"' : '');
      const head = cells(rows[0]).map((c, j) => `<th${align[j] ?? ''}>${inline(c, file)}</th>`).join('');
      const body = rows.slice(2).map(r => '<tr>' + cells(r).map((c, j) => `<td${align[j] ?? ''}>${inline(c, file)}</td>`).join('') + '</tr>').join('');
      const table = `<div class="scroll"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
      const figure = figureFor(file, cells(rows[0]), rows.slice(2).map(cells));
      out.push(figure ? `${figure}\n<details class="data"><summary>Show the table</summary>${table}</details>` : table);
      continue;
    }
    if (/^[-*] /.test(line)) {
      const items: string[] = [];
      for (; i < lines.length && /^([-*] |  )/.test(lines[i]); i++) {
        if (/^[-*] /.test(lines[i])) items.push(lines[i].slice(2)); else items[items.length - 1] += ' ' + lines[i].trim();
      }
      out.push('<ul>' + items.map(t => `<li>${inline(t, file)}</li>`).join('') + '</ul>');
      continue;
    }
    const para: string[] = [];
    for (; i < lines.length && lines[i].trim() && !/^(#{1,4} |```|\||[-*] )/.test(lines[i]); i++) para.push(lines[i].trim());
    out.push(`<p>${inline(para.join(' '), file)}</p>`);
  }
  return out.join('\n');
}

export const docStyles = chartStyles + `
main.doc{padding:40px 0 80px;max-width:980px}
.doc h1{font-size:clamp(32px,3.6vw,46px);line-height:1.1;margin:28px 0 8px}
.doc h2{font-size:26px;margin:48px 0 0}.doc h3{font-size:19px;margin:32px 0 0}
.doc p,.doc li{color:var(--muted);max-width:76ch}.doc li{margin-top:6px}
.doc a{color:var(--accent)}.doc strong{color:var(--ink)}
.doc code{font:13px var(--mono);color:var(--ink)}
.doc .scroll{overflow-x:auto;margin-top:20px;border:1px solid var(--rule);border-radius:10px}
.doc table{font-size:13.5px;min-width:100%}.doc th,.doc td{padding:7px 12px;text-align:left;white-space:nowrap;border-bottom:1px solid var(--rule)}
.doc tbody tr:nth-child(2){color:inherit}.doc .r{text-align:right}
.doc .note{border-left:2px solid var(--accent);padding-left:16px}
.crumbs{font:500 12px/1.4 var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.crumbs a{color:var(--accent)}`;


/** The HTML page for a doc route, or undefined when the route is not a served doc. */
export function docPage(pathname: string, brand: string): string | undefined {
  const route = pathname.replace(/\/$/, '');
  if (route === '/benchmarks') return indexPage(brand);
  const file = byRoute.get(route);
  if (!file) return undefined;
  const source = docs[file];
  const title = /^# (.*)$/m.exec(source)?.[1] ?? 'Benchmarks';
  const body = markdown(source, file);
  return shell(title, brand, `<div class="crumbs"><a href="/#benchmarks">Scribex</a> / <a href="/benchmarks">Benchmarks</a></div>
<p class="note">Scribex was called dgm while these were written, so the tables still say <code>dgm</code>. Diagram files keep the <code>.dgm</code> extension.</p>
${body}`);
}

function indexPage(brand: string) {
  const runs = Object.keys(docs).filter(f => f.startsWith('structure-bench/')).sort();
  const item = (file: string, note: string) => {
    const title = /^# (.*)$/m.exec(docs[file])?.[1] ?? file;
    return `<li><a href="${routes[file]}">${esc(title)}</a>: ${note}</li>`;
  };
  return shell('Benchmarks', brand, `<div class="crumbs"><a href="/#benchmarks">Scribex</a> / Benchmarks</div>
<h1>Benchmarks</h1>
<p>Every number on the home page comes from one of these pages. Each says how to regenerate it and what it does not show.</p>
<ul>
${item('structure-bench.md', 'agents answering architecture questions by reading prose, Mermaid or Scribex source, or by asking the query tool.')}
${runs.map(f => item(f, 'answers, usage and notes for one set of sessions.')).join('\n')}
${item('tokens.md', 'tokens to read a diagram and to write an edit, against Mermaid and Excalidraw.')}
${item('bench.md', 'layout quality and speed against ELK and dagre on the same inputs.')}
</ul>`);
}

function shell(title: string, brand: string, content: string) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" type="image/svg+xml" href="/icon.svg">
<link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<title>${esc(title)} · Scribex</title>
<style>${styles}${docStyles}</style></head>
<body><header><div class="wrap bar">${brand}<a href="/#mcp" class="connect">Connect MCP</a></div></header>
<main class="wrap doc">${content}</main>
<footer class="wrap">${brand}<a href="/">Home</a></footer></body></html>`;
}

