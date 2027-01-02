import { queryDiagram } from '@scribex/cloudflare/toolkit';
import { parse, print, patchText, diffText, versionOf } from '@scribex/core';
import { layout } from '@scribex/layout';
import { esc, renderSvg } from '@scribex/render-svg';

export const original = `direction: down
app: Checkout | Web and mobile [external]
api: Orders API | Submit purchase [api]
db: Order store | Purchases [storage]
jobs: Receipt queue | Email jobs [infra]
mail: Mail worker | Send receipt [compute]
app -> api
api -> db
api -> jobs
jobs -> mail`;

const retry = original.replace('Send receipt','Retry twice');
const failed = retry+'\nfailed: Failed jobs | Manual review [error]\nmail -> failed';
const revisions = [
  ['Retry delivery',retry,'mail'],
  ['Add a failure path',failed,'failed'],
  ['Raise the retry limit',failed.replace('Retry twice','Retry 3 times'),'mail'],
];

export function editTrail() {
  let doc = parse(original).doc;
  const read = print(doc);
  const fullRead = 'version: '+versionOf(doc)+'\n'+read;
  const answer = queryDiagram(doc,{op:'impact',nodes:['mail']});
  const edits = revisions.map(([title,source,target])=>{
    const patch = diffText(doc,parse(source).doc);
    const next = patchText(doc,patch);
    if (!next.ok) throw Error(next.problems.join(', '));
    const base = versionOf(doc);
    const stale = patchText(next.doc,patch);
    doc = next.doc;
    return {title,base,target,patch,doc,version:next.version,full:print(doc),conflict:stale.conflict};
  });
  return {read,answer,edits,fullRead};
}

// o200k_base counts checked against the exact strings by packages/bench/src/interaction.ts.
export const counts = {read:80,answer:38,edits:[[21,68],[26,82],[22,84]]};

export function editDemo() {
  const {read,answer,edits,fullRead} = editTrail();
  const base = parse(read).doc;
  const scenes = [layout(base,{reading:false})];
  for (const edit of edits) scenes.push(layout(edit.doc,{prev:scenes.at(-1),reading:false}));
  // Keep the same pixel scale across edits even when the failure path adds another row.
  const height = Math.max(...scenes.map(s=>s.height));
  const width = Math.max(...scenes.map(s=>s.width));
  const frames = scenes.map((scene,i)=>{
    const version = i ? edits[i-1].version : versionOf(base);
    const target = i ? edits[i-1].target : 'mail';
    const node = scene.nodes.find(n=>n.id===target)!;
    node.style = {...node.style,highlight:'true'};
    return `<div data-revision="${i}" ${i?'hidden':''}><div class="toolbar">Revision ${i}<code>${esc(version)}</code></div>
      ${renderSvg({...scene,height,width},{theme:'dark',background:false})}</div>`;
  });
  const patches=counts.edits.reduce((sum,[patch])=>sum+patch,0);
  const full=counts.edits.reduce((sum,[,rewrite])=>sum+rewrite,0);
  return `<section id="diff" class="block">
<div class="eyebrow">04 / Diff · Agent interactions</div>
<h2>Send the change. <em>Keep the diagram.</em></h2>
<p class="lead">Scribex keeps a versioned diagram. An agent can ask which services depend on the mail worker, then change just the delivery rules. Each accepted patch creates a revision you can revisit.</p>
<div class="choices" role="group" aria-label="Explore an interaction">
${['Check impact',...edits.map(e=>e.title)].map((t,i)=>`<button data-turn="${i}" aria-pressed="${i===1}">${i+1} · ${t}</button>`).join('')}</div>
<div class="workbench">
<div class="changes">
<div data-payload="0" hidden><small>diagram_query · impact mail</small><h3>Who depends on mail?</h3>
<pre>${esc(answer)}</pre><p>Three upstream components appear in the answer. The agent can inspect the affected path without loading the full diagram.</p>
${bars('Query answer',counts.answer,'Full source',counts.read)}
<details><summary>Inspect the original source</summary><pre>${esc(fullRead)}</pre></details></div>
${edits.map((e,i)=>`<div data-payload="${i+1}" ${i?'hidden':''}>
<small>diagram_patch · revision ${i} → ${i+1}</small>
<h3>${e.title}</h3><pre>${esc(e.patch.trimEnd())}</pre>
${bars('Guarded patch',counts.edits[i][0],'Full rewrite',counts.edits[i][1])}
<div class="edit-actions"><button class="apply">Apply patch</button><button class="stale" hidden>Retry old patch</button></div>
<p role="status" data-conflict="Conflict · Expected ${e.conflict!.expected}, found ${e.conflict!.actual}. Revision ${i+1} stays intact. Re-read before retrying." data-applied="Applied · Revision ${i+1} saved in this example.">The @base value must match revision ${i} before this edit can apply.</p>
<details><summary>Compare with the full rewrite</summary><pre>${esc(e.full)}</pre></details>
</div>`).join('')}
</div><div class="versions">${frames.join('')}</div></div>
<p class="caption">This local walkthrough uses the engine’s actual query, diff and patch results. Select any turn to load its starting revision. The bright border marks the component in focus. No diagram is saved to your account.</p>
<div class="tokenfacts">
<div><strong>${counts.answer} vs ${counts.read}</strong>Input tokens<p>Reading the impact answer instead of the full source in this example.</p></div>
<div><strong>${patches} vs ${full}</strong>Output tokens<p>Three guarded patches used ${Math.round((1-patches/full)*100)}% fewer tokens than rewriting the Scribex source three times.</p></div>
<div><strong>77% fewer</strong>Across 55 edits<p>1,158 Scribex patch tokens versus 4,972 tokens for added and removed Mermaid lines across 11 diagrams.</p></div></div>
<details><summary>How we count tokens and where patches cost more</summary>
<p>We count diagram payloads with o200k_base. Both read counts include the version header returned by MCP. Edit counts cover the text the agent writes, including each @base guard. Tool definitions, request envelopes, acknowledgments and model reasoning are excluded. These figures cannot predict a full session bill.</p>
<p>Scribex used fewer tokens on 34 edits, Mermaid on 19, and two tied. The larger benchmark counts changed Mermaid lines with no surrounding context. Long shared styling lines can dominate that comparison. For a single rewired edge on the 250-node example, Mermaid took 14 tokens and Scribex took 27.</p>
<a class="link" href="/benchmarks/tokens">Inspect all 55 edits →</a></details>
</section>`;
}

function bars(label:string,small:number,baseline:string,large:number) {
  return [[label,small],[baseline,large]].map(([name,n])=>
    `<div class="cost"><div>${name}<b>${n} tokens</b></div><div class="meter"><div style="width:${Number(n)*100/large}%"></div></div></div>`).join('');
}
