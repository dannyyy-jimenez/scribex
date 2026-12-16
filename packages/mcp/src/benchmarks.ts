// Means of three runs in docs/structure-bench.md (the Dec 16, one call set). Each tuple is mean seconds, exact answers of 24, mean session tokens, time range.
const runs: {size:number,nodes:number,edges:number,rows:[number,number,number,string][]}[] = [
  {size:12, nodes:29, edges:45, rows:[[17.8,24,64952,'18–18'],[22.6,24,64881,'20–26'],[19.3,23,65037,'18–20'],[20.3,23,64758,'20–22']]},
  {size:60, nodes:121, edges:194, rows:[[20.3,24,65726,'18–24'],[51.0,24,72873,'50–52'],[43.2,24,72694,'37–48'],[41.9,23,71780,'37–48']]},
  {size:300, nodes:575, edges:954, rows:[[30.9,24,69326,'30–32'],[136.6,22,104162,'111–152'],[131.5,23,107258,'117–140'],[141.4,21,104239,'129–150']]},
];
const arms = ['Scribex tools','Prose','Mermaid','Scribex source'];

export function structureBenchmark() {
  return `<div class="structure">
<div class="eyebrow">10 / Benchmarks · Architecture questions</div>
<h2>What breaks if a <em>service fails?</em></h2>
<p class="lead">An agent can read the whole system or ask Scribex for the affected components. We timed eight questions about dependencies, outages, routes and loops, including one after 15 changes.</p>
<div class="sizes" role="group" aria-label="System size">${runs.map(r=>`<button data-size="${r.size}" aria-pressed="${r.size===300}">${r.size} services</button>`).join('')}</div>
<div aria-live="polite">${runs.map(({size,nodes,edges,rows})=>{
    // Against the quickest of the three reading agents at this size, not just prose.
    const best = [1,2,3].reduce((a,i)=>rows[i][0]<rows[a][0]?i:a,1), delta = rows[best][0]-rows[0][0];
    const max = Math.max(...rows.map(row=>row[0]));
    const exact = rows.map((row,i)=>row[1]===24?(i===1?'prose':arms[i]):'').filter(Boolean);
    return `<div class="comparison" id="system-${size}" ${size===300?'':'hidden'}>
<div><div class="eyebrow">${nodes} nodes · ${edges} edges</div>
<strong>${delta<10?delta.toFixed(1):Math.round(delta)}s</strong><h3>faster on average than the quickest read (${arms[best]})</h3>
<p>${exact.length===1?'Only Scribex tools':exact.join(' and ')} answered all 24 questions exactly across three runs. ${size===12?'On a system this small the gap is narrow: Scribex answers every question, including the one after 15 changes, in one call, while a reading agent works the changes through itself.':'On average the agent used '+Math.round(100*(1-rows[0][2]/rows[1][2]))+'% fewer total session tokens with Scribex tools than with prose.'}</p></div>
<div class="races"><div class="race"><span>Input</span><span>Elapsed</span><span>Exact</span><span>Tokens</span></div>
${rows.map(([seconds,exact,tokens,range],i)=>`<div class="race"><span>${arms[i]}</span><span title="${range} s across runs">${Math.round(seconds)} s</span><span>${exact}/24</span><span>${tokens.toLocaleString('en-US')}</span><div class="meter"><div style="width:${seconds/max*100}%"></div></div></div>`).join('')}</div>
</div>`;
  }).join('')}</div>
<p class="caption">Three runs of one Claude agent session per input and size on generated systems; times and tokens are means, with ranges in the report. Each reading agent saw one file. The tool agent asked Scribex every question in one batched query through the built CLI, with the 15 changes applied in memory before the last question. Tokens include about 60k of shared instruction overhead per session. These times measure answering questions, not implementing a feature.</p>
<a class="link" href="/benchmarks/structure">Inspect questions, scoring and session data →</a></div>`;
}
