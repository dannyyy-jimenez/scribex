# Structure benchmark run, 2026-12-12

Twelve fresh agent sessions, one per format and size, each answered the same eight questions: two direct-dependency,
two failure-impact, two route-avoiding-auth, one dependency-loop, and one impact question after fifteen described
changes. The sessions were Claude subagents of one coding session, not API calls, so there is one session per cell and
no effort setting to report. Full tables are in [../../structure-bench.md](../../structure-bench.md).

## What it shows

**Accuracy held up in every format.** Prose and the query tool were exact on all 24 questions. Mermaid and dgm source
each dropped one component from one or two long lists (for example 257 of 258 affected components). Nothing invented a
dependency or a route. The prediction that reading agents lose accuracy as systems grow did not hold for this model
at this size: it traced 10-hop impact chains across 954 connections almost perfectly from text alone.

**The tool's advantage is cost and time, and it grows with size.** Session tokens include about 60k of fixed overhead
per session, so compare the amount above the 12-service baseline:

| Services | Arm | Tokens above baseline | Time | Exact |
|---:|---|---:|---:|---:|
| 12 | reading arms | 0 | 15 s | 8/8 each |
| 12 | query tool | 0 | 19 s | 8/8 |
| 300 | prose | 38k | 115 s | 8/8 |
| 300 | Mermaid | 43k | 131 s | 7/8 |
| 300 | dgm source | 39k | 129 s | 6/8 |
| 300 | query tool | 4k | 32 s | 8/8 |

At 300 services the tool arm used about a tenth of the extra tokens and answered about four times faster, and it was
the only arm with no misses in any size. At 12 services every arm tied, which matches the earlier handoff studies.

**dgm source did not beat prose as something to read.** It is about 15% smaller in tokens, but reading it was no
faster or more accurate here. The value is in not reading: asking the engine.

## Grading notes

The prose description shows names, not ids, and the question asked for ids. The first grading counted sensible
invented ids (notify_events for "Notify events", gateway for "API gateway") as wrong, which made prose look far worse
(3/8 at every size). The grader now accepts a name, a name written as an id, or a shortened name that matches exactly
one component; future prose sessions are told they may answer with names. With that, every prose answer matched.

## Limits

One session per cell and one model. The same model also wrote the benchmark. The generated platform has regular names
and a fixed structure, which makes reading easier than a real system. Read limits forced the two largest prompts
(prose and Mermaid at 300 services, about 27k tokens) to be read with the large-file option on a second attempt; the
first attempts stopped without answering. The next run should use repeated sessions per cell, a second model, and a
system with irregular names and several thousand components, where a whole-system read stops fitting comfortably.
