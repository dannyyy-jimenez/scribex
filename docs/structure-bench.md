# Structure benchmark

Can an agent answer structural questions about a system (what does X use, what breaks if X fails, is there a route
that skips auth, where are the loops, what breaks after fifteen changes) more accurately and cheaply when it reads the
system as prose, as Mermaid or as dgm source, or when it asks dgm's `diagram_query` tool?

The same generated platform is built at three sizes. Gold answers come from a plain graph walk over the generator's
edge list, independent of dgm. Run `pnpm bench:structure` to regenerate this page offline, `--plan` for the live
request list and cost, and `--yes` to run the live arms.

## Offline: what each arm has to read

Tokens are o200k_base, a stand-in for Claude's tokenizer. The prose, Mermaid and dgm arms read the whole system for
every question. The tool column is what an agent reads and writes when it calls `diagram_query` once (plus one
`diagram_patch` for the edits tier); it does not include the tool definitions or the agent's reasoning. Hops is how
far the deepest affected component sits from the failure, which is how many steps a reader has to trace.

| Services | Nodes / edges | Tier | Gold | Hops | Prose | Mermaid | dgm source | dgm tool | Answer |
|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 12 | 29 / 45 | direct | 5 |  | 644 | 735 | 495 | 73 | 17 |
| 12 | 29 / 45 | direct | 4 |  | 644 | 735 | 495 | 70 | 14 |
| 12 | 29 / 45 | impact | 10 | 4 | 644 | 735 | 495 | 83 | 24 |
| 12 | 29 / 45 | impact | 5 | 2 | 644 | 735 | 495 | 68 | 14 |
| 12 | 29 / 45 | route | none |  | 644 | 735 | 495 | 49 | 6 |
| 12 | 29 / 45 | route | exists |  | 644 | 735 | 495 | 72 | 13 |
| 12 | 29 / 45 | loops | 2 |  | 644 | 735 | 495 | 51 | 8 |
| 12 | 29 / 45 | edits | 12 | 6 | 644 | 735 | 495 | 346 | 30 |
| 60 | 121 / 194 | direct | 6 |  | 3113 | 3223 | 2639 | 75 | 19 |
| 60 | 121 / 194 | direct | 6 |  | 3113 | 3223 | 2639 | 77 | 21 |
| 60 | 121 / 194 | impact | 55 | 6 | 3113 | 3223 | 2639 | 216 | 153 |
| 60 | 121 / 194 | impact | 5 | 3 | 3113 | 3223 | 2639 | 73 | 16 |
| 60 | 121 / 194 | route | none |  | 3113 | 3223 | 2639 | 49 | 6 |
| 60 | 121 / 194 | route | exists |  | 3113 | 3223 | 2639 | 72 | 13 |
| 60 | 121 / 194 | loops | 4 |  | 3113 | 3223 | 2639 | 60 | 15 |
| 60 | 121 / 194 | edits | 52 | 6 | 3113 | 3223 | 2639 | 534 | 145 |
| 300 | 575 / 954 | direct | 7 |  | 15758 | 15925 | 13412 | 88 | 30 |
| 300 | 575 / 954 | direct | 7 |  | 15758 | 15925 | 13412 | 88 | 30 |
| 300 | 575 / 954 | impact | 242 | 10 | 15758 | 15925 | 13412 | 787 | 715 |
| 300 | 575 / 954 | impact | 7 | 4 | 15758 | 15925 | 13412 | 82 | 22 |
| 300 | 575 / 954 | route | none |  | 15758 | 15925 | 13412 | 50 | 6 |
| 300 | 575 / 954 | route | exists |  | 15758 | 15925 | 13412 | 73 | 13 |
| 300 | 575 / 954 | loops | 43 |  | 15758 | 15925 | 13412 | 193 | 129 |
| 300 | 575 / 954 | edits | 240 | 10 | 15758 | 15925 | 13412 | 1116 | 709 |

## Self-test

All 24 questions passed: dgm's query answer equals the independent gold answer on every question,
including impact after fifteen scripted patches; empty answers, one-hop answers to impact questions and invented
shortcuts on routes never grade exact; and the dgm, Mermaid and prose encodings carry every component and connection.

## Live results: repeated runs

Each session read its system once and answered every question in order; the last question applies fifteen changes.
Sessions in the prose, Mermaid and dgm arms could only read their one file. The tool arm could only run `dgm outline`,
`dgm query` and `dgm patch`. Tokens, tool calls and time are as reported for each session; session tokens include a
fixed overhead of roughly 60k per session (the agent's own instructions), so compare differences. Answers may name a
component by id or by its name as written. Each run is a fresh set of twelve sessions, one per arm and size.

| Services | Model | Arm | Runs | Exact | Mean recall | Mean time | Time range | Mean session tokens |
|---:|---|---|---:|---:|---:|---:|---:|---:|
| 12 | Larger model | prose | 3 | 24/24 | 100% | 18 s | 15–22 s | 63750 |
| 12 | Larger model | mermaid | 3 | 24/24 | 100% | 17 s | 15–21 s | 64029 |
| 12 | Larger model | dgm | 3 | 23/24 | 100% | 16 s | 15–19 s | 63643 |
| 12 | Larger model | tools | 3 | 24/24 | 100% | 20 s | 18–23 s | 63807 |
| 60 | Larger model | prose | 3 | 24/24 | 100% | 42 s | 32–48 s | 71046 |
| 60 | Larger model | mermaid | 3 | 22/24 | 99.8% | 37 s | 35–42 s | 71377 |
| 60 | Larger model | dgm | 3 | 24/24 | 100% | 41 s | 39–44 s | 71139 |
| 60 | Larger model | tools | 3 | 24/24 | 100% | 24 s | 22–27 s | 67155 |
| 300 | Larger model | prose | 3 | 24/24 | 100% | 137 s | 115–156 s | 104553 |
| 300 | Larger model | mermaid | 3 | 20/24 | 99% | 140 s | 103–187 s | 107931 |
| 300 | Larger model | dgm | 3 | 22/24 | 99.9% | 163 s | 129–182 s | 106674 |
| 300 | Larger model | tools | 3 | 24/24 | 100% | 34 s | 32–36 s | 68019 |

Per tier, exact answers across Larger model's runs (mean recall / mean precision):

| Services | Tier | prose | mermaid | dgm | tools |
|---:|---|---:|---:|---:|---:|
| 12 | direct | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) |
| 12 | impact | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 5/6 (100% / 97%) | 6/6 (100% / 100%) |
| 12 | route | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) |
| 12 | loops | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) |
| 12 | edits | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) |
| 60 | direct | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) |
| 60 | impact | 6/6 (100% / 100%) | 4/6 (99% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) |
| 60 | route | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) |
| 60 | loops | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) |
| 60 | edits | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) |
| 300 | direct | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) |
| 300 | impact | 6/6 (100% / 100%) | 5/6 (99.5% / 100%) | 5/6 (99.9% / 100%) | 6/6 (100% / 100%) |
| 300 | route | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) |
| 300 | loops | 3/3 (100% / 100%) | 1/3 (91% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) |
| 300 | edits | 3/3 (100% / 100%) | 2/3 (99% / 100%) | 2/3 (99.8% / 100%) | 3/3 (100% / 100%) |

### Run 1 (Larger model): [`structure-bench/run-2026-12-12`](structure-bench/run-2026-12-12) ([notes](structure-bench/run-2026-12-12/README.md))

| Services | Arm | Exact | Mean recall | Mean precision | Session tokens | Tool calls | Time |
|---:|---|---:|---:|---:|---:|---:|---:|
| 12 | prose | 8/8 | 100% | 100% | 63664 | 2 | 15 s |
| 12 | mermaid | 8/8 | 100% | 100% | 63988 | 2 | 15 s |
| 12 | dgm | 8/8 | 100% | 100% | 63606 | 2 | 15 s |
| 12 | tools | 8/8 | 100% | 100% | 63935 | 4 | 19 s |
| 60 | prose | 8/8 | 100% | 100% | 69806 | 2 | 32 s |
| 60 | mermaid | 7/8 | 99.7% | 100% | 71173 | 2 | 35 s |
| 60 | dgm | 8/8 | 100% | 100% | 71499 | 2 | 41 s |
| 60 | tools | 8/8 | 100% | 100% | 67097 | 5 | 23 s |
| 300 | prose | 8/8 | 100% | 100% | 101754 | 2 | 115 s |
| 300 | mermaid | 7/8 | 99% | 100% | 106606 | 2 | 131 s |
| 300 | dgm | 6/8 | 99.8% | 100% | 102631 | 2 | 129 s |
| 300 | tools | 8/8 | 100% | 100% | 67787 | 4 | 32 s |

Answers that were not exact:

- `mermaid-60` 60-impact-1: recall 98%, precision 100%
- `mermaid-300` 300-loops-1: recall 95%, precision 100%
- `dgm-300` 300-impact-1: recall 99.5%, precision 100%
- `dgm-300` 300-edits-1: recall 99.5%, precision 100%

### Run 2 (Larger model): [`structure-bench/run-2026-12-12-b`](structure-bench/run-2026-12-12-b)

| Services | Arm | Exact | Mean recall | Mean precision | Session tokens | Tool calls | Time |
|---:|---|---:|---:|---:|---:|---:|---:|
| 12 | prose | 8/8 | 100% | 100% | 63881 | 2 | 22 s |
| 12 | mermaid | 8/8 | 100% | 100% | 64088 | 2 | 21 s |
| 12 | dgm | 7/8 | 100% | 98% | 63663 | 2 | 19 s |
| 12 | tools | 8/8 | 100% | 100% | 63646 | 4 | 23 s |
| 60 | prose | 8/8 | 100% | 100% | 71631 | 2 | 48 s |
| 60 | mermaid | 7/8 | 99.7% | 100% | 71772 | 2 | 42 s |
| 60 | dgm | 8/8 | 100% | 100% | 71008 | 2 | 44 s |
| 60 | tools | 8/8 | 100% | 100% | 66843 | 4 | 27 s |
| 300 | prose | 8/8 | 100% | 100% | 104314 | 2 | 139 s |
| 300 | mermaid | 8/8 | 100% | 100% | 113459 | 2 | 187 s |
| 300 | dgm | 8/8 | 100% | 100% | 108960 | 2 | 182 s |
| 300 | tools | 8/8 | 100% | 100% | 67667 | 4 | 36 s |

Answers that were not exact:

- `dgm-12` 12-impact-2: recall 100%, precision 83%
- `mermaid-60` 60-impact-1: recall 98%, precision 100%

### Run 3 (Larger model): [`structure-bench/run-2026-12-12-c`](structure-bench/run-2026-12-12-c)

| Services | Arm | Exact | Mean recall | Mean precision | Session tokens | Tool calls | Time |
|---:|---|---:|---:|---:|---:|---:|---:|
| 12 | prose | 8/8 | 100% | 100% | 63706 | 2 | 16 s |
| 12 | mermaid | 8/8 | 100% | 100% | 64012 | 2 | 16 s |
| 12 | dgm | 8/8 | 100% | 100% | 63661 | 2 | 15 s |
| 12 | tools | 8/8 | 100% | 100% | 63840 | 5 | 18 s |
| 60 | prose | 8/8 | 100% | 100% | 71702 | 2 | 45 s |
| 60 | mermaid | 8/8 | 100% | 100% | 71186 | 2 | 35 s |
| 60 | dgm | 8/8 | 100% | 100% | 70910 | 2 | 39 s |
| 60 | tools | 8/8 | 100% | 100% | 67525 | 4 | 22 s |
| 300 | prose | 8/8 | 100% | 100% | 107590 | 2 | 156 s |
| 300 | mermaid | 5/8 | 97% | 100% | 103728 | 2 | 103 s |
| 300 | dgm | 8/8 | 100% | 100% | 108430 | 2 | 177 s |
| 300 | tools | 8/8 | 100% | 100% | 68602 | 5 | 34 s |

Answers that were not exact:

- `mermaid-300` 300-impact-1: recall 98%, precision 100%
- `mermaid-300` 300-loops-1: recall 79%, precision 100%
- `mermaid-300` 300-edits-1: recall 98%, precision 100%
