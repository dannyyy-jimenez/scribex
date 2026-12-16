# Structure benchmark runs, 2026-12-16: one call

Three more sets of twelve sessions (this folder, `-e` and `-f`), one per format and size, after one change to the
tool arm. Full tables are in [../../structure-bench.md](../../structure-bench.md). As before, the sessions were Claude
subagents of one coding session, not API calls; up to fifteen ran at once. The reading arms' rules did not change.

## What changed for the tool arm

**What-if patch lines in a batched query.** `scribex query file.dgm -` now accepts patch lines (`+ a -> b`,
`- notify`, ...) between questions: the questions after them see the change, in memory, and the file is not written.
The rules tell the agent to put every question, then the fifteen changes, then the question about the changed system,
in one command. A tool session is now three tool calls (read the task, one query, write the answers) instead of four;
the reading sessions take two (read, write).

## What it shows

**Scribex tools were the fastest at every size**, against the quickest reading agent at each size:
17.8 s against 19.3 s for Mermaid at 12 services, 20.3 s against 41.9 s for dgm source at 60, and 30.9 s against
131.5 s for Mermaid at 300. At 12 services the tool sessions took 18 s in all three runs; Mermaid took 18 to 20 s, so
the lead there is small, about 1.5 s on average.

**Only the tool arm was exact on every question** in all three runs. The reading arms each missed some answers:
Mermaid at 12 and 300 services, dgm source at every size, and prose at 300.

## Limits

One model, and the same model wrote the benchmark. The generated platform has regular names, which helps the reading
arms. Sessions ran in parallel, so their times include some contention. The tool sessions in this folder ran with a
what-if feature built for this benchmark's last question; it is a general CLI feature, documented in the README, but
the benchmark is the reason it exists. Three of the `-e` sessions (prose, Mermaid and dgm source at 300 services)
were stopped by a usage limit before writing any answer and were run again from the start, alongside `-f`.
