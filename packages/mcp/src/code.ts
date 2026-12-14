// Landing section: a code diagram. Each message of the sequence is bound to the method that implements it, the
// file it lives in and the tests that check it; the step player walks the messages and highlights the matching
// row of the contract panel.
import { parse, coding } from '@scribex/core';
import { layout } from '@scribex/layout';
import { renderSvg, esc } from '@scribex/render-svg';

export const holdSource = `title: Inventory hold / POST /holds
goal: Keep two units in stock. Retrying the same key must never reserve twice.
type: sequence
consumers: checkout

checkout: Checkout | Cart screen
api: Holds API | POST /holds [api]
stock: Inventory | Atomic stock update [storage]

checkout -> api: reserve(req) [ref=M1, signature="reserve(req: HoldRequest): Promise<Reply>", types="HoldRequest = { key: string, sku: string, qty: number }", tests="T1 · Reject nonpositive quantities before writing.", file="src/api/holds.ts", change=edited, method=reserve, vars=req]
api -> stock: holdOnce(key, sku, qty) [ref=M2, signature="holdOnce(key: string, sku: string, qty: number): Promise<HoldResult>", types="Check the key and update stock in one transaction.", tests="T2 · Concurrent retries decrement stock once.", file="src/stock/hold.ts", change=new, method=holdOnce, vars="key, sku, qty, available"]
alt used: Key already used {
  api -.-> checkout: 200 · Existing hold [ref=M3, tests="T3 · Return the original hold ID.", file="src/api/holds.ts", change=edited, method=reserve, vars=holdId]
} else short: New key and available < qty + 2 {
  api -.-> checkout: 409 · Insufficient stock [ref=M4, signature="conflict(sku: string): Reply", tests="T4 · With 5 in stock, requesting 4 leaves 5.", file="src/http/errors.ts", change=existing, method=conflict, vars=sku]
} else ok: New key and available >= qty + 2 {
  api -.-> checkout: 201 · Hold created [ref=M5, tests="T5 · With 6 in stock, requesting 4 leaves 2.", file="src/api/holds.ts", change=edited, method=reserve, vars=holdId]
}`;

export function codeDiagram(icon: (name: 'back' | 'play' | 'pause' | 'next' | 'code') => string) {
  const { doc } = parse(holdSource);
  const code = coding(doc)!;
  const svg = renderSvg(layout(doc), { theme: 'dark', background: false, sequenceSteps: true });
  const name = (id: string) => doc.nodes.get(id)!.label.split('|')[0].trim();
  const steps = [...doc.edges.values()].map(e => ({ ref: code.refs.get(e.id)!, caption: `${code.refs.get(e.id)} · ${name(e.from)} → ${name(e.to)} · ${e.label}` }));
  return `<section class="block" id="code"><div class="eyebrow">02 / Code · Design before the build</div>
<h2>From design <em>to code</em></h2>
<p class="lead">A code diagram binds each message to the method that implements it, the file it lives in and the tests that check it. Step through the design and the panel follows, so a reviewer reads the behaviour and the contract together.</p>
<article class="lesson coded" id="lesson-code" data-focus="0">
<div class="toolbar"><b>${icon('code')} inventory-hold.dgm</b><div class="player">
<button data-prev aria-label="Previous step">${icon('back')}</button>
<button data-play aria-label="Play sequence">${icon('play')}${icon('pause')}<span>Replay</span></button>
<button data-next aria-label="Next step">${icon('next')}</button></div></div>
<div tabindex="0" role="group" aria-label="Inventory hold design. Space to play or pause, arrow keys to step." class="board replay">${svg}</div>
<div class="scrub"><output>Overview</output><div>${steps.map((s, i) =>
    `<button data-caption="${esc(s.caption)}" title="${esc(s.caption)}" aria-label="Step ${i + 1} · ${esc(s.caption)}">${esc(s.ref)}</button>`).join('')}</div></div>
<details><summary>Source · ${doc.edges.size} messages, ${code.files.length} files</summary><div class="inputs one"><pre>${esc(holdSource)}</pre></div></details>
</article>
<p class="caption">Bind a message with <code>ref</code>, <code>signature</code>, <code>types</code>, <code>tests</code>, <code>file</code>, <code>change=new|edited|existing</code>, <code>method</code> and <code>vars</code>. <code>consumers:</code> names who starts the interaction and <code>goal:</code> states the intent. The parser rejects duplicate refs, absolute paths and a file marked both new and edited.</p>
</section>`;
}
