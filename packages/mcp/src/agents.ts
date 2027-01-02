// 05 / Agents: how Scribex keeps an agent's round trips few. Every call and reply below is computed from the
// engine at build time (queries, what-if patches and patch problems), on the same diagram as the Diff section.
import { queryDiagram } from '@scribex/cloudflare/toolkit';
import { parse, patchText, type Doc } from '@scribex/core';
import { esc } from '@scribex/render-svg';
import { original } from './edits.ts';

/** The CLI's batch output for these stdin lines: questions, and patch lines applied in memory. The landing test
 *  checks this text against the real `scribex query <file> -`. */
export function whatIf(doc: Doc, lines: string[]) {
  const steps: ({ ask: string } | { patch: string[] })[] = [];
  for (const l of lines) {
    const last = steps[steps.length - 1];
    if (/^[+~-]\s/.test(l)) last && 'patch' in last ? last.patch.push(l) : steps.push({ patch: [l] });
    else steps.push({ ask: l });
  }
  return steps.map((s, i) => {
    if ('patch' in s) {
      const r = patchText(doc, s.patch.join('\n'), { force: true });
      if (!r.ok || r.problems.length) throw Error('what-if example must apply cleanly');
      doc = r.doc;
      return `## ${i + 1}. patch (${s.patch.length} line${s.patch.length === 1 ? '' : 's'})\napplied ${s.patch.length} change${s.patch.length === 1 ? '' : 's'} in memory; the questions after this see them`;
    }
    const [op, nodes] = s.ask.split(' ');
    return `## ${i + 1}. ${s.ask}\n` + queryDiagram(doc, { op, nodes: nodes?.split(',') }).replace(/^version: .*\n/, '').trimEnd();
  }).join('\n\n') + '\n';
}

export const whatIfLines = ['depends app', '- api -> jobs', 'depends app'];
const batch = [{ op: 'impact', nodes: ['mail'] }, { op: 'depends', nodes: ['app'] }, { op: 'path', from: ['app'], to: ['mail'] }, { op: 'cycles' }];
export const typo = '+ api -> mial';
export const badFlag = '~ db [storag]';

export function agentExchanges() {
  const doc = parse(original).doc;
  const slip = patchText(doc, typo), rejected = patchText(doc, badFlag);
  if (!slip.ok || !slip.problems.length || rejected.ok) throw Error('typo examples changed behavior');
  return [
    {
      id: 'batch', tab: 'Ask four questions', tool: 'diagram_query',
      call: '{\n "id": "receipts",\n "queries": [\n' + batch.map(q => '  ' + JSON.stringify(q).replace(/,"/g, ', "').replace(/":/g, '": ')).join(',\n') + '\n ]\n}',
      reply: queryDiagram(doc, { queries: batch }).trimEnd(),
      note: 'Four answers in one round trip. A question that names a missing id gets an error in its place; the other answers still come back.',
    },
    {
      id: 'whatif', tab: 'Try a change first', tool: 'scribex query receipts.dgm -',
      call: whatIfLines.join('\n'),
      reply: whatIf(doc, whatIfLines).trimEnd(),
      note: 'Patch lines between questions change the diagram in memory, so “what would checkout stop relying on?” is answered before anything is written.',
    },
    {
      id: 'typo', tab: 'Recover from a typo', tool: 'diagram_patch',
      call: `${typo}\n\n${badFlag}`,
      reply: `# ${typo}\nversion: ${slip.version}\napplied: as sent\nproblems: ${slip.problems.join('; ')}\n\n# ${badFlag}\n${rejected.problems.join('\n')}`,
      note: 'Mistakes come back with the fix named, so the next call is a correction, not a re-read. A patch that cannot apply changes nothing.',
    },
  ];
}

export function agentsSection(icon: (name: 'code') => string) {
  const ex = agentExchanges();
  return `<section id="agents" class="block">
<div class="eyebrow">05 / Agents · Built for tool calls</div>
<h2>Patch it, ask it, <em>in one call</em></h2>
<p class="lead">Agents pay for every round trip. In Scribex an edit is a few patch lines, questions batch, and a change can be tried in memory first, so most work takes one call and no re-reading.</p>
<div class="choices" role="group" aria-label="Agent exchanges">${ex.map((e, i) => `<button data-agent="${e.id}" aria-pressed="${i === 0}">${i + 1} · ${e.tab}</button>`).join('')}</div>
${ex.map((e, i) => `<div class="exchange" data-exchange="${e.id}" ${i ? 'hidden' : ''}>
<div><div class="toolbar"><b>${icon('code')} Call</b><small>${esc(e.tool)}</small></div><pre>${esc(e.call)}</pre></div>
<div><div class="toolbar"><b>${icon('code')} Reply</b><small>${i === 2 ? 'problems, trimmed' : 'verbatim'}</small></div><pre>${esc(e.reply)}</pre></div>
<p>${esc(e.note)}</p></div>`).join('')}
<div class="tokenfacts">
<div><strong>3 calls</strong>Per benchmark session<p>Tool calls in every session of the structure benchmark: one batched query carried all the questions and the what-if changes.</p></div>
<div><strong>24 of 24</strong>Exact in every run<p>At 12, 60 and 300 services. Agents reading prose, Mermaid or Scribex source each missed some.</p></div>
<div><strong>31 s vs 132 s</strong>At 300 services<p>Against the quickest reading agent. <a class="inline" href="#benchmarks">See the benchmark</a>.</p></div></div>
<p class="caption">Replies are the engine’s output for the diagram in the Diff section above. The patch replies leave out share links and the layout report. The same tools run over MCP, in the <code>scribex</code> CLI and in the browser.</p>
</section>`;
}
