// Landing section: an epic split for parallel agents. Three task diagrams share one epic key; the real planner
// (the same code diagram_plan runs) checks the split, groups it into waves and draws the plan. Every reply and
// every refusal on the page is computed at build time from these sources, never written by hand.
import { parse, planEpic, planSource, planText, PlanError, print } from '@scribex/core';
import { layout } from '@scribex/layout';
import { renderSvg, esc } from '@scribex/render-svg';

/** examples/epic/*.dgm, verbatim (a test keeps them equal) */
export const epicSources: Record<string, string> = {
  promo: `epic: CHK-42
task: promo
owns: test/promo.test.ts
check: pnpm test promo
title: Apply a promo code
goal: A valid code takes its percentage off the merchandise subtotal; an expired or unknown code changes nothing.
type: sequence
consumers: cart

cart: Cart | checkout page [external]
promo: Promo | src/promo.ts [compute]
codes: Codes | promo table [storage]

cart -> promo: apply(code, subtotal) [ref=M1, signature="applyPromo(code: string, subtotal: Cents): Discount", types="Discount = {code, cents}. Cents is a whole number.", tests="SAVE10 on 5,000 gives 500 · expired gives 0 · unknown gives 0", file="src/promo.ts", change=new, method="applyPromo", vars="code, subtotal"]
promo -> codes: find(code) [file="src/codes.ts", change=existing, method="findCode", vars="code"]
codes -.-> promo: percent, expires [file="src/codes.ts", change=existing, method="findCode", vars="percent, expires"]
promo -.-> cart: discount [file="src/promo.ts", change=new, method="applyPromo", vars="cents"]
`,
  gift: `epic: CHK-42
task: gift
owns: test/gift.test.ts
check: pnpm test gift
title: Redeem a gift card
goal: Use the card balance up to the amount due and keep the rest on the card.
type: sequence
consumers: cart

cart: Cart | checkout page [external]
gift: Gift cards | src/gift.ts [compute]
ledger: Ledger | card balances [storage]

cart -> gift: redeem(card, due) [ref=M1, signature="redeemGift(card: string, due: Cents): Redemption", types="Redemption = {card, cents, left}.", tests="balance 3,000 on 5,000 due uses 3,000 · balance 8,000 leaves 3,000 · empty card uses 0", file="src/gift.ts", change=new, method="redeemGift", vars="card, due"]
gift -> ledger: debit(card, cents) [file="src/ledger.ts", change=existing, method="debit", vars="card, cents"]
ledger -.-> gift: left [file="src/ledger.ts", change=existing, method="debit", vars="left"]
gift -.-> cart: redemption [file="src/gift.ts", change=new, method="redeemGift", vars="cents, left"]
`,
  receipt: `epic: CHK-42
task: receipt
needs: promo, gift
owns: test/receipt.test.ts
check: pnpm test receipt
title: Itemise the receipt
goal: The receipt lists the promo discount and the gift card amount as separate lines, and the total matches the charge.
type: sequence
consumers: orders

orders: Orders | order placed [external]
receipt: Receipt | src/receipt.ts [compute]
promo: Promo | src/promo.ts [compute]
gift: Gift cards | src/gift.ts [compute]

orders -> receipt: render(order) [ref=M1, signature="renderReceipt(order: Order): Receipt", types="Receipt = {lines: Line[], total: Cents}.", tests="promo and gift each get a line · total = subtotal - discount - gift", file="src/receipt.ts", change=new, method="renderReceipt", vars="order"]
receipt -> promo: applyPromo(code, subtotal) [file="src/promo.ts", change=existing, method="applyPromo", vars="code, subtotal"]
promo -.-> receipt: discount [file="src/promo.ts", change=existing, method="applyPromo", vars="cents"]
receipt -> gift: redemption(order) [file="src/gift.ts", change=existing, method="redeemGift", vars="card"]
gift -.-> receipt: cents [file="src/gift.ts", change=existing, method="redeemGift", vars="cents"]
receipt -.-> orders: receipt [file="src/receipt.ts", change=new, method="renderReceipt", vars="lines, total"]
`,
};

const items = (edit: (key: string, src: string) => string = (_, s) => s) =>
  Object.entries(epicSources).map(([key, src]) => ({ doc: parse(edit(key, src)).doc, ref: `${key}.dgm` }));
const map = (source: string) => renderSvg(layout(parse(source).doc), { theme: 'dark', background: false });

/** what the planner says about a broken split: its first problem, exactly as diagram_plan prints it */
function refusal(edit: (key: string, src: string) => string, extra: { doc: ReturnType<typeof parse>['doc']; ref: string }[] = []): string {
  try { planEpic([...items(edit), ...extra]); } catch (e) { if (e instanceof PlanError) return e.problems[0]; throw e; }
  throw Error('the landing page expects this split to be refused');
}

/** the header lines of a task diagram: what makes it part of the epic */
const header = (src: string) => src.split('\n').filter(l => /^(epic|task|needs|owns|check|title):/.test(l)).join('\n');

export function epicPlan(icon: (name: 'code' | 'diagram') => string) {
  const start = planEpic(items());
  const half = planEpic(items(), ['promo', 'gift']);
  // a third agent's diagram that edits promo's file: the planner refuses until one needs the other
  const banner = parse('epic: CHK-42\ntask: banner\nowns: src/promo.ts\ncheck: pnpm test banner\ntitle: Show the promo banner\nx: X').doc;
  const refused = [
    ['A cycle', 'promo needs receipt, which needs promo', refusal((k, s) => k === 'promo' ? s.replace('task: promo\n', 'task: promo\nneeds: receipt\n') : s)],
    ['A shared file', 'a banner task also edits src/promo.ts', refusal((_, s) => s, [{ doc: banner, ref: 'banner.dgm' }])],
    ['A hidden dependency', 'receipt calls promo but only needs gift', refusal((k, s) => k === 'receipt' ? s.replace('needs: promo, gift', 'needs: gift') : s)],
    ['No check', 'gift names no test of its own', refusal((k, s) => k === 'gift' ? s.replace('check: pnpm test gift\n', '') : s)],
  ];
  const states = [
    { label: 'Plan', svg: map(planSource(start)), reply: planText(start).split('\n\n')[0], ok: true },
    { label: 'Wave 1 passes', svg: map(planSource(half)), reply: planText(half).split('\n\n')[0], ok: true },
  ];
  const cycle = refused[0][2];
  const loop = print(parse(`title: CHK-42 · refused
direction: right
promo: Apply a promo code | needs receipt [error]
receipt: Itemise the receipt | needs promo [error]
gift: Redeem a gift card | 2 files [api]
promo -> receipt
receipt -> promo [error]
gift -> receipt`).doc);
  states.push({ label: 'Promo needs receipt', svg: map(loop), reply: `this split is not safe to hand to parallel agents yet (1 problem):\n- ${cycle}`, ok: false });

  return `<section class="block" id="plan"><div class="eyebrow">03 / Plan · Built for parallel agents</div>
<h2>One epic, <em>many agents</em></h2>
<p class="lead">Scribex is built to split work so as many agents as possible can build at once. Write one diagram per task under a shared epic key. Each one names the files only it changes and the check that proves it works on its own. <code>diagram_plan</code> refuses any split where agents could collide, and returns the waves to hand out.</p>
<article class="lesson coded planned" id="lesson-plan">
<div class="toolbar"><b>${icon('diagram')} diagram_plan · ${esc(start.epic)}</b><div class="states">${states.map((s, i) =>
    `<button data-plan="${i}" aria-pressed="${i === 0}">${esc(s.label)}</button>`).join('')}</div></div>
${states.map((s, i) => `<div class="plan-state" data-plan-state="${i}"${i ? ' hidden' : ''}>
<div class="board">${s.svg}</div>
<pre class="reply${s.ok ? '' : ' refused'}" aria-live="polite">${esc(s.reply)}</pre></div>`).join('\n')}
<details><summary>The three task diagrams · ${start.tasks.length} tasks, ${start.waves.length} waves, up to ${start.width} agents at once</summary><div class="inputs three">${
    Object.entries(epicSources).map(([k, src]) => `<pre aria-label="${esc(k)}.dgm">${esc(header(src))}\n…</pre>`).join('')}</div></details>
</article>
<ul class="refuses" aria-label="What diagram_plan refuses">${refused.map(([name, what, msg]) =>
    `<li><b>${esc(name)}</b><span>${esc(what)}</span><code>${esc(msg)}</code></li>`).join('')}</ul>
<p class="caption">Add <code>epic:</code>, <code>task:</code>, <code>needs:</code>, <code>owns:</code> and <code>check:</code> to the top of each diagram, and <code>repo:</code> when the epic spans repositories. A code diagram’s new and edited files count as owned and its existing files as read, so the planner also catches a dependency that <code>needs:</code> leaves out. The same check runs as <code>scribex plan</code> in the CLI.</p>
</section>`;
}
