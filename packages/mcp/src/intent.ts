// Landing section: an intent split for parallel agents. A spec (the high-level design) and four task diagrams
// (the low-level plans) share one intent key; the real planner, the code diagram_plan runs, checks the split, groups
// it into waves and draws the plan. Each task in the plan opens its own plan with the step player. Every reply and
// every refusal on the page is computed at build time from these sources, never written by hand.
import { coding, parse, planIntent, planSource, planText, PlanError, print, type Doc } from '@scribex/core';
import { layout } from '@scribex/layout';
import { renderSvg, esc } from '@scribex/render-svg';

/**
 * examples/ticketsfour/*.dgm, verbatim (a test keeps them equal): a TicketsFour change across its API, web and mobile
 * repositories. The design is illustrative; the file names are examples, not TicketsFour's source.
 */
export const intentSources: Record<string, string> = {
  spec: `intent: cancelled-events
title: TicketsFour · cancelled events leave Upcoming
goal: When an organizer cancels, fans stop seeing the event as upcoming on web and mobile, their tickets say Cancelled, and every holder is emailed. Older apps keep working.
type: sequence

organizer: Organizer | dashboard [external]
fan: Fan | web or app [external]
api: Events API | Python [api]
web: Web | Next.js [compute]
app: Mobile | Expo [compute]
mail: Email | provider [infra]

organizer -> api: cancel the event [step=S1]
api -> api: keep the event and its tickets, mark it cancelled [step=S2]
api -> mail: tell every ticket holder [step=S3]
fan -> web: open upcoming events
web -> api: GET /events?upcoming=1
api -.-> web: upcoming without cancelled events, each with status [step=S4]
web -.-> fan: list without it, Cancelled on its page [step=S5]
fan -> app: open My tickets
app -> api: GET /me/tickets
api -.-> app: tickets with event status [step=S6]
app -.-> fan: Cancelled badge and refund note [step=S7]
`,
  api: `intent: cancelled-events
task: api
repo: api
covers: S1, S2, S4, S6
owns: tests/test_cancelled_events.py
check: pytest tests/test_cancelled_events.py
title: Cancel an event and keep it out of Upcoming
goal: Cancelling keeps the event and its tickets. Listings gain a status field and lose none, so older apps keep working.
type: sequence
consumers: organizer, client

organizer: Organizer | dashboard [external]
client: Web and mobile | any version [external]
events: Events | app/events [api]

organizer -> events: POST /events/{id}/cancel [ref=M1, signature="cancel_event(event_id: UUID, by: User) -> Event", types="Event.status: Literal['scheduled', 'cancelled']. Only the event's organizer may cancel.", tests="organizer cancels: status cancelled, tickets kept · another user gets 403 · cancelling twice changes nothing", file="app/events/service.py", change=edited, method="cancel_event", vars="event_id, by"]
events -> events: publish event.cancelled after commit [file="app/events/service.py", change=edited, method="cancel_event", vars="event"]
events -.-> organizer: 200 · cancelled event [file="app/events/service.py", change=edited, method="cancel_event", vars="event"]
client -> events: GET /events?upcoming=1 [signature="list_upcoming(now: datetime) -> list[EventOut]", types="EventOut adds status and removes nothing.", tests="a cancelled event is not upcoming · every old field is still sent", file="app/events/routes.py", change=edited, method="list_upcoming", vars="now"]
events -.-> client: events with status [file="app/events/schemas.py", change=edited, method="EventOut", vars="status"]
client -> events: GET /me/tickets [signature="my_tickets(user: User) -> list[TicketOut]", types="TicketOut adds event_status.", tests="a cancelled event's ticket says cancelled", file="app/tickets/routes.py", change=edited, method="my_tickets", vars="user"]
events -.-> client: tickets with event_status [file="app/tickets/schemas.py", change=edited, method="TicketOut", vars="event_status"]
`,
  web: `intent: cancelled-events
task: web
repo: web
covers: S5
owns: src/lib/events.test.ts
check: pnpm test events
title: Hide cancelled events on the web
goal: Upcoming leaves cancelled events out and the event page says Cancelled. A server without status still works.
type: sequence
consumers: fan

fan: Fan | browser [external]
page: Upcoming | src/app/events/page.tsx [compute]
lib: Events client | src/lib/events.ts [compute]
api: Events API | GET /events [api]

fan -> page: open Upcoming [ref=M1, signature="UpcomingPage(): Promise<JSX.Element>", tests="a cancelled event is not listed · an empty list says No upcoming events", file="src/app/events/page.tsx", change=edited, method="UpcomingPage", vars="events"]
page -> lib: upcoming() [signature="upcoming(): Promise<EventView[]>", types="EventView.status: 'scheduled' | 'cancelled'. A missing status means scheduled (older server).", tests="missing status reads as scheduled · cancelled is dropped even if the server sends it", file="src/lib/events.ts", change=edited, method="upcoming", vars="res"]
lib -> api: GET /events?upcoming=1 [file="src/lib/events.ts", change=edited, method="upcoming", vars="url"]
api -.-> lib: events with status [file="src/lib/events.ts", change=edited, method="toView", vars="status"]
lib -.-> page: scheduled events only [file="src/lib/events.ts", change=edited, method="upcoming", vars="events"]
page -.-> fan: list, Cancelled on the event page [signature="EventStatus({status}): JSX.Element | null", file="src/components/EventStatus.tsx", change=new, method="EventStatus", vars="status"]
`,
  mobile: `intent: cancelled-events
task: mobile
repo: mobile
covers: S7
owns: src/tickets/__tests__/status.test.ts
check: npm test -- status
title: Show cancelled tickets in the app
goal: My tickets marks a cancelled event's tickets with a badge and the refund note. An older server without status still works.
type: sequence
consumers: fan

fan: Fan | iOS or Android [external]
screen: My tickets | src/tickets/TicketsScreen.tsx [compute]
hook: useTickets | src/tickets/useTickets.ts [compute]
api: Events API | GET /me/tickets [api]

fan -> screen: open My tickets [ref=M1, signature="TicketsScreen(): JSX.Element", tests="a cancelled ticket shows the badge and refund note · a scheduled one shows neither", file="src/tickets/TicketsScreen.tsx", change=edited, method="TicketsScreen", vars="tickets"]
screen -> hook: useTickets() [signature="useTickets(): { tickets: TicketView[]; refresh(): void }", types="TicketView.eventStatus is scheduled when the server omits it.", tests="missing event_status reads as scheduled · a stale refresh never overwrites a newer one", file="src/tickets/useTickets.ts", change=edited, method="useTickets", vars="tickets"]
hook -> api: GET /me/tickets [file="src/tickets/useTickets.ts", change=edited, method="useTickets", vars="url"]
api -.-> hook: tickets with event_status [file="src/tickets/useTickets.ts", change=edited, method="toTicketView", vars="eventStatus"]
hook -.-> screen: tickets [file="src/tickets/useTickets.ts", change=edited, method="useTickets", vars="tickets"]
screen -.-> fan: Cancelled badge, refund note [signature="CancelledBadge({refund}): JSX.Element", file="src/tickets/CancelledBadge.tsx", change=new, method="CancelledBadge", vars="refund"]
`,
  notify: `intent: cancelled-events
task: notify
repo: api
needs: api
covers: S3
owns: tests/test_cancel_notice.py
check: pytest tests/test_cancel_notice.py
title: Email every ticket holder
goal: Each holder of a cancelled event gets one email with the refund timeline. A retry never sends twice.
type: sequence
consumers: events

events: Events | event.cancelled [api]
notify: Notices | app/notify/cancelled.py [compute]
tickets: Tickets | holders [storage]
mail: Email | provider [infra]

events -> notify: event.cancelled [file="app/events/service.py", change=existing, method="cancel_event", vars="event"]
notify -> notify: send the notices [ref=M2, signature="notify_cancelled(event: Event) -> int", types="Returns how many emails were queued. Keyed by event and ticket, so a retry queues nothing new.", tests="3 holders get 3 emails · a retry queues 0 · a refunded ticket still gets the notice", file="app/notify/cancelled.py", change=new, method="notify_cancelled", vars="event"]
notify -> tickets: holders(event_id) [file="app/tickets/queries.py", change=existing, method="holders", vars="event_id"]
tickets -.-> notify: tickets with emails [file="app/tickets/queries.py", change=existing, method="holders", vars="tickets"]
notify -> mail: Event cancelled · refund in 5–10 days [file="app/notify/cancelled.py", change=new, method="notify_cancelled", vars="ticket, email"]
`,
};

type Item = { doc: Doc; ref: string };
const items = (edit: (key: string, src: string) => string = (_, s) => s, keys = Object.keys(intentSources)): Item[] =>
  keys.map(key => ({ doc: parse(edit(key, intentSources[key])).doc, ref: `${key}.dgm` }));
// sequenceSteps also tags each node with data-part, which the page uses to open a task's plan
const map = (source: string) => renderSvg(layout(parse(source).doc), { theme: 'dark', background: false, sequenceSteps: true });

/** what the planner says about a broken split, exactly as diagram_plan prints it: the first problem, or the first that matches */
function refusal(edit: (key: string, src: string) => string, pick?: RegExp, extra: Item[] = []): string {
  try { planIntent([...items(edit), ...extra]); } catch (e) {
    if (!(e instanceof PlanError)) throw e;
    const found = pick ? e.problems.find(p => pick.test(p)) : e.problems[0];
    if (found) return found;
  }
  throw Error('the landing page expects this split to be refused with ' + (pick ?? 'a problem'));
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
  const half = planIntent(items(), start.waves[0]);
  const spec = start.spec!;
  const swap = (key: string, from: string, to: string) => (k: string, src: string) => k === key ? src.replace(from, to) : src;
  // a fifth agent's diagram that edits a file the api task also changes, in the same wave
  const search = parse('intent: cancelled-events\ntask: search\nrepo: api\ncovers: S4\nowns: app/events/routes.py\ncheck: pytest tests/test_search.py\ntitle: Search events\nx: X').doc;
  const refused = [
    ['A cycle', 'api waits for notify, which waits for api', refusal(swap('api', 'covers:', 'needs: notify\ncovers:'), /^cycle:/)],
    ['A shared file', 'a search task also edits app/events/routes.py', refusal((_, s) => s, /could both change/, [{ doc: search, ref: 'search.dgm' }])],
    ['A hidden dependency', 'notify hooks into cancel_event but no longer needs api', refusal(swap('notify', 'needs: api\n', ''), /^notify uses/)],
    ['A step nobody builds', 'mobile drops S7, the Cancelled badge', refusal(swap('mobile', 'covers: S7', 'covers:'), /covered by no task/)],
    ['A call nobody designs', 'notify hooks into cancel, the api designs cancel_event', refusal(swap('notify', 'method="cancel_event"', 'method="cancel"'), /calls cancel /)],
    ['No check', 'web names no test of its own', refusal(swap('web', 'check: pnpm test events\n', ''), /no check/)],
  ];
  const states = [
    { label: 'Plan', svg: map(planSource(start)), reply: planText(start).split('\n\n')[0], ok: true },
    { label: 'Wave 1 passes', svg: map(planSource(half)), reply: planText(half).split('\n\n')[0], ok: true },
  ];
  const loop = print(parse(`title: cancelled-events · refused
direction: right
api: Cancel an event | needs notify [error]
notify: Email every ticket holder | needs api [error]
web: Hide cancelled events on the web | web · S5 [api]
mobile: Show cancelled tickets in the app | mobile · S7 [api]
api -> notify
notify -> api [error]`).doc);
  states.push({ label: 'api waits for notify', svg: map(loop), reply: `this split is not safe to hand to parallel agents yet (1 problem):\n- ${refused[0][2]}`, ok: false });

  const byKey = new Map(start.tasks.map(t => [t.key, t]));
  const checkpoint = (key: string, title: string, detail: string, pressed: boolean) =>
    `<button data-open="${esc(key)}" aria-controls="plan-${esc(key)}" aria-pressed="${pressed}"><b>${esc(title)}</b><small>${esc(detail)}</small></button>`;
  const steps = (ids: string[]) => ids.join(', ');

  return `<section class="block" id="plan"><div class="eyebrow">03 / Plan · Built for parallel agents</div>
<h2>One intent, <em>many agents</em></h2>
<p class="lead">Scribex is built to split work so as many agents as possible can build at once. Draw the intent once as a spec, then give each task its own plan: the files only it changes, the check that proves it works on its own, and the spec steps it delivers. <code>diagram_plan</code> refuses any split where agents could collide, and returns the waves to hand out.</p>
<p class="lead">Here, a TicketsFour bug fixed across its Python API, Next.js site and Expo app: a cancelled event still showed as upcoming. Three agents start at once, one per repository, and a fourth follows once the API lands. Tap any task to open its plan.</p>
<article class="lesson coded planned" id="lesson-plan">
<div class="toolbar"><b>${icon('diagram')} diagram_plan · ${esc(start.intent)}</b><div class="states">${states.map((s, i) =>
    `<button data-plan="${i}" aria-pressed="${i === 0}">${esc(s.label)}</button>`).join('')}</div></div>
${states.map((s, i) => `<div class="plan-state" data-plan-state="${i}"${i ? ' hidden' : ''}>
<div class="board">${s.svg}</div>
<pre class="reply${s.ok ? '' : ' refused'}" aria-live="polite">${esc(s.reply)}</pre></div>`).join('\n')}
<div class="checkpoints" aria-label="Open a plan">
<div class="wave"><span>Intent</span>${checkpoint('spec', spec.title.replace(/^TicketsFour · /, ''), `spec · S1–S${spec.steps.length}`, true)}</div>
${start.waves.map((w, i) => `<div class="wave"><span>Wave ${i + 1}</span>${w.map(k => {
    const t = byKey.get(k)!;
    return checkpoint(k, t.title, `${t.repo} · ${steps(t.covers)} · ${t.check}`, false);
  }).join('')}</div>`).join('\n')}
</div>
${design('spec', `Intent ${start.intent} · ${spec.steps.length} steps`, icon, true)}
${start.tasks.map(t => design(t.key, `Wave ${start.waves.findIndex(w => w.includes(t.key)) + 1} · covers ${t.covers.join(', ')}`, icon, false)).join('\n')}
</article>
<ul class="refuses" aria-label="What diagram_plan refuses">${refused.map(([name, what, msg]) =>
    `<li><b>${esc(name)}</b><span>${esc(what)}</span><code>${esc(msg)}</code></li>`).join('')}</ul>
<p class="caption">The spec is the intent’s one diagram without <code>task:</code>; mark the messages to build with <code>[step=S1]</code>. Each task adds <code>intent:</code>, <code>task:</code>, <code>covers:</code>, <code>needs:</code>, <code>owns:</code> and <code>check:</code> to the top of its code diagram, and <code>repo:</code> when the intent spans repositories. New and edited files count as owned and existing ones as read, so the planner also catches a dependency that <code>needs:</code> leaves out and a call to a method the owning task never designs. The same check runs as <code>scribex plan</code> in the CLI. The TicketsFour design is illustrative: file and method names are examples, not its source.</p>
</section>`;
}
