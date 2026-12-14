import { parse } from '@scribex/core';
import { layout } from '@scribex/layout';
import { renderSvg, esc, THEMES } from '@scribex/render-svg';

interface Lesson {
  id: string;
  name: string;
  people: [string,keyof typeof THEMES.dark.roles][];
  // One ordered message list for both engines. A dashed line denotes a reply.
  messages: [number,number,string,boolean?][];
  question: string;
  options: string[];
  correct: number;
  why: string;
  finding: string;
  cue: string;
  action: string;
  focus: number;
  tryIt: string;
  citation: string;
  url: string;
}

export const lessons: Lesson[] = [
  {
    id:'pace', name:'Pacing',
    people:[['Checkout','external'],['Orders API','api'],['Stock DB','storage']],
    messages:[[0,1,'Place order'],[1,2,'Reserve stock'],[2,1,'Hold confirmed',true],[1,2,'Commit order'],[2,1,'Order saved',true],[1,0,'201 Created',true]],
    question:'Paused at step 3: has Checkout heard anything back yet?', options:['Yes · Hold confirmed','No · nothing yet'], correct:1,
    why:'“Hold confirmed” goes to the Orders API, not Checkout. Nothing reaches Checkout until “201 Created”, after the order is saved.',
    finding:'Across 56 investigations, dividing lessons into segments improved learning on average and took more time.',
    focus:3, cue:'Segment the operation', action:'Show all messages',
    tryIt:'The player stops at step 3 and hides what comes later, so the board shows only what has happened so far. In the full view you have to find that moment yourself.',
    citation:'Rey et al. · 2019',url:'https://doi.org/10.1007/s10648-018-9456-4',
  },
  {
    id:'color', name:'Role color',
    people:[['Wallet','external'],['Beacon','api'],['Cobalt','infra']],
    messages:[[0,1,'Request pass'],[1,2,'Queue renewal'],[2,1,'Queued',true],[1,0,'Renewal pending',true]],
    question:'Which service is the API?', options:['Beacon','Cobalt'], correct:0,
    why:'Beacon’s header and activation bar use the API blue from the key. Cobalt uses the infrastructure orange. The Mermaid view has no roles to check.',
    finding:'A 52-person eye-tracking study found that color coding helped learners match text to illustrations.',
    focus:0, cue:'Match roles across the diagram', action:'Remove color',
    tryIt:'Service code names don’t say what each one does. Match each header’s color to the key, then remove color and try again.',
    citation:'Özçelik et al. · 2009',url:'https://doi.org/10.1016/j.compedu.2009.03.002',
  },
  {
    id:'intent', name:'Code review',
    people:[['Tickets','external'],['Events API','api'],['Event DB','storage']],
    messages:[[0,1,'Load tickets'],[1,2,'Read event'],[2,1,'Cancelled · free',true],[1,0,'Show notice',true]],
    question:'This event was free. Does the patch below still show the notice the diagram requires?',
    options:['Yes · approve','No · request changes'],correct:1,
    why:'The diagram sends “Show notice” for a free, cancelled event. With price = 0 the patch evaluates to false and hides it. Add this case to the tests.',
    finding:'Developers in a Microsoft code review study described understanding the change as central to review.',
    focus:3, cue:'Compare the rule with the patch', action:'Run the free-ticket case',
    tryIt:'Step 3 is the input and the last arrow is the required output. Run the patch on that input and compare.',
    citation:'Bacchelli & Bird · 2013',url:'https://www.microsoft.com/en-us/research/publication/expectations-outcomes-and-challenges-of-modern-code-review/',
  },
  {
    id:'signal', name:'Attention',
    people:[['App','external'],['Gateway','api'],['Payments','compute']],
    messages:[[0,1,'Pay'],[1,2,'Charge'],[2,1,'Timeout',true],[1,2,'Check status'],[2,1,'Paid',true],[1,0,'Receipt',true]],
    question:'What does the gateway send right after the timeout?',options:['Charge','Check status'],correct:1,
    why:'Step four checks the previous attempt. Repeating the charge could collect payment twice.',
    finding:'A meta-analysis of 29 experiments found an average learning benefit from visual cues, with substantial variation.',
    focus:3, cue:'Direct attention to one decision', action:'Remove emphasis',
    tryIt:'The charge and the status check take the same route. The accent marks the failure; read down from it to find the recovery.',
    citation:'Alpizar et al. · 2020',url:'https://doi.org/10.1007/s11423-020-09748-7',
  },
  {
    id:'route', name:'Path tracing',
    people:[['Browser','external'],['Upload API','api'],['File store','storage']],
    messages:[[0,1,'Request URL'],[1,2,'Sign upload'],[2,1,'Signed URL',true],[1,0,'Return URL',true],[0,2,'Upload bytes'],[2,0,'Stored',true]],
    question:'Do file bytes pass through the Upload API?',options:['Yes','No'],correct:1,
    why:'The API issues a URL. Step five goes directly from the browser to the file store, crossing the API lifeline without stopping there.',
    finding:'In graph search experiments, path length, crossings and continuity affected how people traced connections.',
    focus:5, cue:'Follow the endpoints', action:'Remove endpoint cues',
    tryIt:'The player outlines the sender and receiver of the selected message, so a participant the arrow only passes over stays plain.',
    citation:'Ware et al. · 2002',url:'https://doi.org/10.1057/palgrave.ivs.9500013',
  },
  {
    id:'recall', name:'Recall',
    people:[['Inbox','external'],['Messages API','api'],['Queue','infra']],
    messages:[[0,1,'Send message'],[1,2,'Enqueue'],[2,1,'Job ID',true],[1,0,'202 Accepted',true]],
    question:'Which reply did Inbox receive?',options:['Job ID','202 Accepted'],correct:1,
    why:'The queue returned the job ID to the Messages API. Inbox only got “202 Accepted”: the message is queued, not yet delivered.',
    finding:'Retrieval practice improved delayed retention of prose in a controlled study. This immediate exercise cannot measure long-term recall.',
    focus:0, cue:'Retrieve the sequence from memory', action:'Hide diagrams',
    tryIt:'Read the four messages once. Hide both views, then reconstruct the exchange in order before checking your answer.',
    citation:'Roediger & Karpicke · 2006',url:'https://doi.org/10.1111/j.1467-9280.2006.01693.x',
  },
];

export function sources(l: Lesson) {
  const scribex = ['type: sequence', ...l.people.map(([name,role],i)=>`p${i}: ${name} [${role}]`),
    ...l.messages.map(([a,b,label,reply])=>`p${a} ${reply?'-.->':'->'} p${b}: ${label}`)].join('\n');
  const mermaid = ['sequenceDiagram', ...l.people.map(([name],i)=>`participant p${i} as ${name}`),
    ...l.messages.map(([a,b,label,reply])=>`p${a}${reply?'-->>':'->>'}p${b}: ${label}`)].join('\n');
  return {scribex,mermaid};
}

export function research(icon: (name:'back'|'play'|'pause'|'next')=>string) {
  return `<section id="science" class="block">
<div class="eyebrow">03 / Compare · Six interactive comparisons</div>
<h2>How we design for <em>human review</em></h2>
<p class="lead">Mermaid and Scribex show the same exchange. Change one cue in Scribex and see which decision it helps you check.</p>
<div class="choices" role="group" aria-label="Research examples">${lessons.map((l,i)=>
    `<button data-lesson="${l.id}" aria-controls="lesson-${l.id}" aria-pressed="${i===0}">${l.name}</button>`).join('')}</div>
${lessons.map((l,i)=>{
    const {scribex,mermaid} = sources(l);
    const scene = layout(parse(scribex).doc);
    const svg = renderSvg(scene,{theme:'dark',background:false,sequenceSteps:true});
    const captions = l.messages.map(([a,b,label])=>l.people[a][0]+' → '+l.people[b][0]+' · '+label);
    return `<article id="lesson-${l.id}" class="lesson" data-focus="${l.focus}" ${i?'hidden':''}>
<div class="rationale"><div><small>Evidence · <a class="inline" href="${l.url}">${esc(l.citation)} ↗</a></small><p>${esc(l.finding)}</p></div>
<div><small>${esc(l.cue)}</small><p>${esc(l.tryIt)}</p></div></div>
<div class="brief"><h3>${esc(l.question)}</h3>
${l.id==='intent'?'<code>showNotice = cancelled &amp;&amp; price &gt; 0</code>':''}</div>
<div class="experiment"><span class="cue-state" aria-live="polite"></span>
<button class="switch-cue ${l.id==='recall'?'cover':l.id==='color'?'mono':''}" aria-pressed="false">${esc(l.action)}</button></div>
<div class="pair">
<div><div class="toolbar"><b>Mermaid</b><small>Static SVG</small></div>
<div class="board"><img loading="lazy" src="/compare/${l.id}.svg" alt="${esc(captions.join('. '))}"></div></div>
<div><div class="toolbar"><b>Scribex</b><div class="player">
<button data-prev aria-label="Previous step">${icon('back')}</button>
<button data-play aria-label="Play sequence">${icon('play')}${icon('pause')}<span>Replay</span></button>
<button data-next aria-label="Next step">${icon('next')}</button></div></div>
<div tabindex="0" role="group" aria-label="Replay. Space to play or pause, arrow keys to step." class="board replay">${svg}</div>
</div></div>
${l.id==='color'?`<div class="key"><small>Key</small>${[...new Set(l.people.map(([,role])=>role))].sort().map(role=>`<span style="--swatch:${THEMES.dark.roles[role].stroke}">${role==='infra'?'infrastructure':role}</span>`).join('')}</div>`:''}
<div class="scrub"><output>Overview</output><div>${captions.map((caption,j)=>
        `<button data-ends="p${l.messages[j][0]} p${l.messages[j][1]}" data-caption="${esc(caption)}" title="${esc(caption)}" aria-label="Step ${j+1} · ${esc(caption)}">${j+1}</button>`).join('')}</div></div>
<div class="exercise">
${l.id==='recall'?`<div class="rebuild" hidden><p>Choose the messages in their original order.</p>${[2,0,3,1].map(k=>`<button data-order="${k}">${l.messages[k][2]}</button>`).join('')}<output></output></div>`:''}
${l.options.map((option,j)=>`<button data-answer="${j===l.correct}" ${l.id==='recall'?'disabled':''}>${esc(option)}</button>`).join('')}
</div>
<div class="verdict" role="status" data-why="${esc(l.why)}"></div>
<details><summary>Compare both sources · ${l.messages.length} messages</summary><div class="inputs">
<div>Mermaid<pre>${esc(mermaid)}</pre></div><div>Scribex<pre>${esc(scribex)}</pre></div></div></details>
</article>`;
  }).join('')}
<p class="caption">The Mermaid 12.4.1 example uses the dark theme with mirrored participants off. Scribex renders role colors and activation bars. The player adds pacing, emphasis and endpoint cues. The code check and recall exercise are teaching examples. These studies informed the design. We haven’t measured which view people understand faster or remember longer. Answers stay in your browser.</p>
</section>`;
}
