# Structure benchmark runs, 2026-12-16

Three fresh sets of twelve sessions (this folder, `-b` and `-c`), one per format and size, after two changes to the
tool arm. Full tables are in [../../structure-bench.md](../../structure-bench.md). As before, the sessions were Claude
subagents of one coding session, not API calls; up to fifteen ran at once.

## What changed for the tool arm

- **The built CLI.** On Dec 12 the tool sessions ran `pnpm -s dgm`, which compiles the TypeScript source with tsx on
  every call: about 0.45 s each, and a session chained about ten of them. They now run `dist/cli.js`, what
  `npx scribex` runs, at about 0.06 s a call.
- **Batched questions.** `scribex query file.dgm -` (and `queries` in `diagram_query`) answers several questions in
  one call. The rules tell the agent so, and that the questions already give each component's id.

## The first wording, kept for the record

The first three tool sessions of this run used a rule that said "once you have the outline, ask every question you
can in one batched query". That sent the agent to the outline first, a model turn it did not need, since the questions
give every id. Those answers and their usage are in [first-wording](first-wording): exact on all 24 questions, at
25 s, 28 s and 35 s for 12, 60 and 300 services. The rule was reworded ("the questions give each component's id, so
you rarely need the outline"), and the three tool sessions of this run were redone with it, as were all of runs `-b`
and `-c`. The reading arms' rules did not change.

## What it shows

**At 12 services the tools now tie with prose** (20.2 s against 20.5 s, three runs each). Reading Mermaid or dgm
source was still about 2 s quicker (18.2 s and 18.7 s). With the work in one batched call, the tool session is one
read, one query, one patch with its follow-up query, and one write; the time left is model turns, not the CLI.

**From 60 services on the tools are much faster and use fewer tokens**: 22 s against 39 to 50 s at 60 services, and
34 s against 131 to 142 s at 300, with about 34k fewer session tokens than prose at 300.

**Only the tool arm was exact on every question** in all three runs. At 300 services Mermaid and dgm source each
dropped about 1% of two long impact lists in one run; at 12, dgm source named a component that is not affected, in
two runs.

## Limits

One model, and the same model wrote the benchmark. The generated platform has regular names, which helps the reading
arms. Sessions ran in parallel, so their times include some contention; the reading arms at 12 services were about
2 s slower than on Dec 12, so compare arms within a set rather than across days.
