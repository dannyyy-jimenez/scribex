// Means of three runs in docs/structure-bench.md. Each tuple is mean seconds, exact answers of 24, mean session tokens, time range.
const runs: {size:number,nodes:number,edges:number,rows:[number,number,number,string][]}[] = [
  {size:12, nodes:29, edges:45, rows:[[20,24,63807,'18–23'],[18,24,63750,'15–22'],[17,24,64029,'15–21'],[16,23,63643,'15–19']]},
  {size:60, nodes:121, edges:194, rows:[[24,24,67155,'22–27'],[42,24,71046,'32–48'],[37,22,71377,'35–42'],[41,24,71139,'39–44']]},
  {size:300, nodes:575, edges:954, rows:[[34,24,68019,'32–36'],[137,24,104553,'115–156'],[140,20,107931,'103–187'],[163,22,106674,'129–182']]},
];
const arms = ['Scribex tools','Prose','Mermaid','Scribex source'];

export function structureBenchmark() {
  return `<div class="structure">
<div class="eyebrow">10 / Benchmarks · Architecture questions</div>
<h2>What breaks if a <em>service fails?</em></h2>
<p class="lead">An agent can read the whole system or ask Scribex for the affected components. We timed eight questions about dependencies, outages, routes and loops, including one after 15 changes.</p>
<div class="sizes" role="group" aria-label="System size">${runs.map(r=>`<button data-size="${r.size}" aria-pressed="${r.size===300}">${r.size} services</button>`).join('')}</div>
<div aria-live="polite">${runs.map(({size,nodes,edges,rows})=>{
    const delta = rows[1][0]-rows[0][0];
    const max = Math.max(...rows.map(row=>row[0]));
    return `<div class="comparison" id="system-${size}" ${size===300?'':'hidden'}>
<div><div class="eyebrow">${nodes} nodes · ${edges} edges</div>
<strong>${Math.abs(delta)}s</strong><h3>${delta>0?'saved':'longer'} on average with Scribex tools</h3>
<p>Both prose and Scribex tools answered all 24 questions exactly across three runs. ${size===12?'On this small system, reading the file was quicker.':'On average the agent used '+Math.round(100*(1-rows[0][2]/rows[1][2]))+'% fewer total session tokens with Scribex tools than with prose.'}</p></div>
<div class="races"><div class="race"><span>Input</span><span>Elapsed</span><span>Exact</span><span>Tokens</span></div>
${rows.map(([seconds,exact,tokens,range],i)=>`<div class="race"><span>${arms[i]}</span><span title="${range} s across runs">${seconds} s</span><span>${exact}/24</span><span>${tokens.toLocaleString('en-US')}</span><div class="meter"><div style="width:${seconds/max*100}%"></div></div></div>`).join('')}</div>
</div>`;
  }).join('')}</div>
<p class="caption">Three runs of one Claude agent session per input and size on generated systems; times and tokens are means, with ranges in the report. Each reading agent saw one file. The tool agent used Scribex’s outline, query and patch commands. Tokens include about 60k of shared instruction overhead per session. These times measure answering questions, not implementing a feature.</p>
<a class="link" href="/benchmarks/structure">Inspect questions, scoring and session data →</a></div>`;
}
