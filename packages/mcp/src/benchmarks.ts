// Means of three runs in docs/structure-bench.md (the Dec 16 set). Each tuple is mean seconds, exact answers of 24, mean session tokens, time range.
const runs: {size:number,nodes:number,edges:number,rows:[number,number,number,string][]}[] = [
  {size:12, nodes:29, edges:45, rows:[[20.2,24,65065,'19–21'],[20.5,24,64798,'20–21'],[18.2,24,64939,'17–19'],[18.7,22,64773,'18–20']]},
  {size:60, nodes:121, edges:194, rows:[[22.4,24,65842,'21–23'],[49.6,24,72715,'42–58'],[40.9,24,72433,'38–42'],[39.3,24,71387,'38–43']]},
  {size:300, nodes:575, edges:954, rows:[[33.7,24,69507,'34–34'],[130.7,24,103548,'112–160'],[142.3,22,109113,'123–153'],[137.7,22,104281,'130–144']]},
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
${Math.abs(delta)<1?'<strong>Tie</strong><h3>with prose on average, one batched query against one read</h3>':`<strong>${Math.round(Math.abs(delta))}s</strong><h3>${delta>0?'saved':'longer'} on average with Scribex tools</h3>`}
<p>Both prose and Scribex tools answered all 24 questions exactly across three runs. ${size===12?'On this small system the tools tie with prose; reading Mermaid was about 2 s quicker.':'On average the agent used '+Math.round(100*(1-rows[0][2]/rows[1][2]))+'% fewer total session tokens with Scribex tools than with prose.'}</p></div>
<div class="races"><div class="race"><span>Input</span><span>Elapsed</span><span>Exact</span><span>Tokens</span></div>
${rows.map(([seconds,exact,tokens,range],i)=>`<div class="race"><span>${arms[i]}</span><span title="${range} s across runs">${Math.round(seconds)} s</span><span>${exact}/24</span><span>${tokens.toLocaleString('en-US')}</span><div class="meter"><div style="width:${seconds/max*100}%"></div></div></div>`).join('')}</div>
</div>`;
  }).join('')}</div>
<p class="caption">Three runs of one Claude agent session per input and size on generated systems; times and tokens are means, with ranges in the report. Each reading agent saw one file. The tool agent used Scribex’s query and patch commands, several questions per call, through the built CLI. Tokens include about 60k of shared instruction overhead per session. These times measure answering questions, not implementing a feature.</p>
<a class="link" href="/benchmarks/structure">Inspect questions, scoring and session data →</a></div>`;
}
