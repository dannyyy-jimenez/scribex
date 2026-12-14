// Landing section: an intent split for parallel agents. A spec (the high-level design) and three task diagrams
// (the low-level plans) share one intent key; the real planner, the code diagram_plan runs, checks the split, groups
// it into waves and draws the plan. Each task in the plan opens its own plan with the step player. Every reply and
// every refusal on the page is computed at build time from these sources, never written by hand.
import { coding, parse, planIntent, planSource, planText, PlanError, print, type Doc } from '@scribex/core';
import { layout } from '@scribex/layout';
import { renderSvg, esc } from '@scribex/render-svg';

/** examples/intent/*.dgm, verbatim (a test keeps them equal) */
export const intentSources: Record<string, string> = {
  spec: `intent: CHK-42
title: Discounts at checkout
goal: A shopper can pay with a promo code and a gift card together, and the receipt shows each one.
type: sequence

shopper: Shopper | checkout page [external]
cart: Cart | existing checkout [compute]
promo: Promo codes | new [compute]
gift: Gift cards | new [compute]
orders: Orders | existing [storage]
receipt: Receipt | new [compute]

shopper -> cart: enter a promo code
cart -> promo: apply the code to the subtotal [step=S1]
promo -.-> cart: discount, or none if expired [step=S2]
shopper -> cart: pay with a gift card
cart -> gift: redeem up to the amount due [step=S3]
gift -.-> cart: amount used, balance left [step=S4]
cart -> orders: place the order
orders -> receipt: itemise the order [step=S5]
receipt -.-> shopper: promo and gift card on separate lines [step=S6]
`,
  promo: `intent: CHK-42
task: promo
owns: test/promo.test.ts
check: pnpm test promo
covers: S1, S2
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
  gift: `intent: CHK-42
task: gift
owns: test/gift.test.ts
check: pnpm test gift
covers: S3, S4
title: Redeem a gift card
goal: Use the card balance up to the amount due and keep the rest on the card.
type: sequence
consumers: cart, receipt

cart: Cart | checkout page [external]
receipt: Receipt | itemised lines [external]
gift: Gift cards | src/gift.ts [compute]
ledger: Ledger | card balances [storage]

cart -> gift: redeem(card, due) [ref=M1, signature="redeemGift(card: string, due: Cents): Redemption", types="Redemption = {card, cents, left}.", tests="balance 3,000 on 5,000 due uses 3,000 · balance 8,000 leaves 3,000 · empty card uses 0", file="src/gift.ts", change=new, method="redeemGift", vars="card, due"]
gift -> ledger: debit(card, cents) [file="src/ledger.ts", change=existing, method="debit", vars="card, cents"]
ledger -.-> gift: left [file="src/ledger.ts", change=existing, method="debit", vars="left"]
gift -.-> cart: redemption [file="src/gift.ts", change=new, method="redeemGift", vars="cents, left"]
receipt -> gift: line(redemption) [signature="giftLine(r: Redemption): Line", types="Line = {label, cents}. Pure: formats a recorded redemption and charges nothing.", tests="3,000 used gives Gift card -30.00 · 0 used gives no line", file="src/gift.ts", change=new, method="giftLine", vars="r"]
gift -.-> receipt: line [file="src/gift.ts", change=new, method="giftLine", vars="label, cents"]
`,
  receipt: `intent: CHK-42
task: receipt
needs: promo, gift
owns: test/receipt.test.ts
check: pnpm test receipt
covers: S5, S6
title: Itemise the receipt
goal: The receipt lists the promo discount and the gift card amount as separate lines, and the total matches the charge.
type: sequence
consumers: orders

orders: Orders | order placed [external]
receipt: Receipt | src/receipt.ts [compute]
promo: Promo | src/promo.ts [compute]
gift: Gift cards | src/gift.ts [compute]

orders -> receipt: render(order) [ref=M1, signature="renderReceipt(order: Order): Receipt", types="Receipt = {lines: Line[], total: Cents}. order.gift is the Redemption checkout recorded; the receipt never charges the card.", tests="promo and gift each get a line · total = subtotal - discount - gift", file="src/receipt.ts", change=new, method="renderReceipt", vars="order"]
receipt -> promo: applyPromo(code, subtotal) [file="src/promo.ts", change=existing, method="applyPromo", vars="code, subtotal"]
promo -.-> receipt: discount [file="src/promo.ts", change=existing, method="applyPromo", vars="cents"]
receipt -> gift: giftLine(order.gift) [file="src/gift.ts", change=existing, method="giftLine", vars="gift"]
gift -.-> receipt: line [file="src/gift.ts", change=existing, method="giftLine", vars="line"]
receipt -.-> orders: receipt [file="src/receipt.ts", change=new, method="renderReceipt", vars="lines, total"]
`,
};

type Item = { doc: Doc; ref: string };
const items = (edit: (key: string, src: string) => string = (_, s) => s, keys = Object.keys(intentSources)): Item[] =>
  keys.map(key => ({ doc: parse(edit(key, intentSources[key])).doc, ref: `${key}.dgm` }));
// sequenceSteps also tags each node with data-part, which the page uses to open a task's plan
const map = (source: string) => renderSvg(layout(parse(source).doc), { theme: 'dark', background: false, sequenceSteps: true });

/** what the planner says about a broken split: its first problem, exactly as diagram_plan prints it */
function refusal(edit: (key: string, src: string) => string, extra: Item[] = []): string {
  try { planIntent([...items(edit), ...extra]); } catch (e) { if (e instanceof PlanError) return e.problems[0]; throw e; }
  throw Error('the landing page expects this split to be refused');
}

type Icon = (name: 'back' | 'play' | 'pause' | 'next' | 'code' | 'diagram') => string;

/** one plan (the spec or a task) with its step player, as section 02 shows the hold design */
function design(key: string, label: string, icon: Icon, open: boolean): string {
  const { doc } = parse(intentSources[key]);
  const code = coding(doc);
  const svg = renderSvg(layout(doc), { theme: 'dark', background: false, sequenceSteps: true });
  const name = (id: string) => doc.nodes.get(id)!.label.split('|')[0].trim();
  const steps = [...doc.edges.values()].map(e => {
    const tag = code?.refs.get(e.id) ?? e.style?.step;
    return { tag: tag ?? '·', context: !tag, caption: `${code?.refs.get(e.id) ?? e.style?.step ?? ''}${code?.refs.get(e.id) || e.style?.step ? ' · ' : ''}${name(e.from)} → ${name(e.to)} · ${e.label ?? ''}` };
  });
  return `<div class="design coded" data-design="${esc(key)}" id="plan-${esc(key)}"${open ? '' : ' hidden'}>
<div class="toolbar"><b>${icon('code')} ${esc(key)}.dgm · ${esc(label)}</b><div class="player">
<button data-prev aria-label="Previous step">${icon('back')}</button>
<button data-play aria-label="Play sequence">${icon('play')}${icon('pause')}<span>Replay</span></button>
<button data-next aria-label="Next step">${icon('next')}</button></div></div>
<div tabindex="0" role="group" aria-label="${esc(doc.meta.title ?? key)}. Space to play or pause, arrow keys to step." class="board replay">${svg}</div>
<div class="scrub"><output>Overview</output><div>${steps.map((s, i) =>
    `<button${s.context ? ' class="ctx"' : ''} data-caption="${esc(s.caption)}${s.context ? ' (context, not a step)' : ''}" title="${esc(s.caption)}" aria-label="Step ${i + 1} · ${esc(s.caption)}">${esc(s.tag)}</button>`).join('')}</div></div>
<details><summary>Source</summary><div class="inputs one"><pre>${esc(intentSources[key])}</pre></div></details>
</div>`;
}

export function intentPlan(icon: Icon) {
  const start = planIntent(items());
  const half = planIntent(items(), ['promo', 'gift']);
  const spec = start.spec!;
  // a fourth agent's diagram that edits promo's file: the planner refuses until one needs the other
  const banner = parse('intent: CHK-42\ntask: banner\nowns: src/promo.ts\ncheck: pnpm test banner\ncovers: S2\ntitle: Show the promo banner\nx: X').doc;
  const refused = [
    ['A cycle', 'promo needs receipt, which needs promo', refusal((k, s) => k === 'promo' ? s.replace('task: promo\n', 'task: promo\nneeds: receipt\n') : s)],
    ['A shared file', 'a banner task also edits src/promo.ts', refusal((k, s) => k === 'promo' ? s.replace('covers: S1, S2', 'covers: S1') : s, [{ doc: banner, ref: 'banner.dgm' }])],
    ['A hidden dependency', 'receipt calls promo but only needs gift', refusal((k, s) => k === 'receipt' ? s.replace('needs: promo, gift', 'needs: gift') : s)],
    ['A step nobody builds', 'receipt drops S6 from covers', refusal((k, s) => k === 'receipt' ? s.replace('covers: S5, S6', 'covers: S5') : s)],
    ['A call nobody designs', 'receipt calls giftLines, gift designs giftLine', refusal((k, s) => k === 'receipt' ? s.replace('method="giftLine", vars="gift"', 'method="giftLines", vars="gift"') : s)],
    ['No check', 'gift names no test of its own', refusal((k, s) => k === 'gift' ? s.replace('check: pnpm test gift\n', '') : s)],
  ];
  const states = [
    { label: 'Plan', svg: map(planSource(start)), reply: planText(start).split('\n\n')[0], ok: true },
    { label: 'Wave 1 passes', svg: map(planSource(half)), reply: planText(half).split('\n\n')[0], ok: true },
  ];
  const loop = print(parse(`title: CHK-42 · refused
direction: right
promo: Apply a promo code | needs receipt [error]
receipt: Itemise the receipt | needs promo [error]
gift: Redeem a gift card | S3, S4 · 2 files [api]
promo -> receipt
receipt -> promo [error]
gift -> receipt`).doc);
  states.push({ label: 'Promo needs receipt', svg: map(loop), reply: `this split is not safe to hand to parallel agents yet (1 problem):\n- ${refused[0][2]}`, ok: false });

  const byKey = new Map(start.tasks.map(t => [t.key, t]));
  const checkpoint = (key: string, title: string, detail: string, pressed: boolean) =>
    `<button data-open="${esc(key)}" aria-controls="plan-${esc(key)}" aria-pressed="${pressed}"><b>${esc(title)}</b><small>${esc(detail)}</small></button>`;
  const steps = (ids: string[]) => ids.length > 1 ? `${ids[0]}–${ids[ids.length - 1]}` : ids.join('');

  return `<section class="block" id="plan"><div class="eyebrow">03 / Plan · Built for parallel agents</div>
<h2>One intent, <em>many agents</em></h2>
<p class="lead">Scribex is built to split work so as many agents as possible can build at once. Draw the intent once as a spec, then give each task its own plan: the files only it changes, the check that proves it works on its own, and the spec steps it delivers. <code>diagram_plan</code> refuses any split where agents could collide, and returns the waves to hand out.</p>
<article class="lesson coded planned" id="lesson-plan">
<div class="toolbar"><b>${icon('diagram')} diagram_plan · ${esc(start.intent)}</b><div class="states">${states.map((s, i) =>
    `<button data-plan="${i}" aria-pressed="${i === 0}">${esc(s.label)}</button>`).join('')}</div></div>
${states.map((s, i) => `<div class="plan-state" data-plan-state="${i}"${i ? ' hidden' : ''}>
<div class="board">${s.svg}</div>
<pre class="reply${s.ok ? '' : ' refused'}" aria-live="polite">${esc(s.reply)}</pre></div>`).join('\n')}
<div class="checkpoints" aria-label="Open a plan">
<div class="wave"><span>Intent</span>${checkpoint('spec', spec.title, `spec · ${steps(spec.steps.map(s => s.id))}`, true)}</div>
${start.waves.map((w, i) => `<div class="wave"><span>Wave ${i + 1}</span>${w.map(k => {
    const t = byKey.get(k)!;
    return checkpoint(k, t.title, `${steps(t.covers)} · ${t.owns.length} files · ${t.check}`, false);
  }).join('')}</div>`).join('\n')}
</div>
${design('spec', `Intent ${start.intent} · ${spec.steps.length} steps`, icon, true)}
${start.tasks.map(t => design(t.key, `Wave ${start.waves.findIndex(w => w.includes(t.key)) + 1} · covers ${t.covers.join(', ')}`, icon, false)).join('\n')}
</article>
<ul class="refuses" aria-label="What diagram_plan refuses">${refused.map(([name, what, msg]) =>
    `<li><b>${esc(name)}</b><span>${esc(what)}</span><code>${esc(msg)}</code></li>`).join('')}</ul>
<p class="caption">The spec is the intent’s one diagram without <code>task:</code>; mark the messages to build with <code>[step=S1]</code>. Each task adds <code>intent:</code>, <code>task:</code>, <code>covers:</code>, <code>needs:</code>, <code>owns:</code> and <code>check:</code> to the top of its code diagram, and <code>repo:</code> when the intent spans repositories. New and edited files count as owned and existing ones as read, so the planner also catches a dependency that <code>needs:</code> leaves out and a call to a method the owning task never designs. The same check runs as <code>scribex plan</code> in the CLI.</p>
</section>`;
}
