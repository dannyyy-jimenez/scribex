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

| Services | Set | Arm | Runs | Exact | Mean recall | Mean time | Time range | Mean session tokens |
|---:|---|---|---:|---:|---:|---:|---:|---:|
| 12 | Dec 12, source CLI | prose | 3 | 24/24 | 100% | 18 s | 15–22 s | 63750 |
| 12 | Dec 12, source CLI | mermaid | 3 | 24/24 | 100% | 17 s | 15–21 s | 64029 |
| 12 | Dec 12, source CLI | dgm | 3 | 23/24 | 100% | 16 s | 15–19 s | 63643 |
| 12 | Dec 12, source CLI | tools | 3 | 24/24 | 100% | 20 s | 18–23 s | 63807 |
| 60 | Dec 12, source CLI | prose | 3 | 24/24 | 100% | 42 s | 32–48 s | 71046 |
| 60 | Dec 12, source CLI | mermaid | 3 | 22/24 | 99.8% | 37 s | 35–42 s | 71377 |
| 60 | Dec 12, source CLI | dgm | 3 | 24/24 | 100% | 41 s | 39–44 s | 71139 |
| 60 | Dec 12, source CLI | tools | 3 | 24/24 | 100% | 24 s | 22–27 s | 67155 |
| 300 | Dec 12, source CLI | prose | 3 | 24/24 | 100% | 137 s | 115–156 s | 104553 |
| 300 | Dec 12, source CLI | mermaid | 3 | 20/24 | 99% | 140 s | 103–187 s | 107931 |
| 300 | Dec 12, source CLI | dgm | 3 | 22/24 | 99.9% | 163 s | 129–182 s | 106674 |
| 300 | Dec 12, source CLI | tools | 3 | 24/24 | 100% | 34 s | 32–36 s | 68019 |
| 12 | Dec 16, built CLI, batched | prose | 3 | 24/24 | 100% | 21 s | 20–21 s | 64798 |
| 12 | Dec 16, built CLI, batched | mermaid | 3 | 24/24 | 100% | 18 s | 17–19 s | 64939 |
| 12 | Dec 16, built CLI, batched | dgm | 3 | 22/24 | 100% | 19 s | 18–20 s | 64773 |
| 12 | Dec 16, built CLI, batched | tools | 3 | 24/24 | 100% | 20 s | 19–21 s | 65065 |
| 60 | Dec 16, built CLI, batched | prose | 3 | 24/24 | 100% | 50 s | 42–58 s | 72715 |
| 60 | Dec 16, built CLI, batched | mermaid | 3 | 24/24 | 100% | 41 s | 38–42 s | 72433 |
| 60 | Dec 16, built CLI, batched | dgm | 3 | 24/24 | 100% | 39 s | 38–43 s | 71387 |
| 60 | Dec 16, built CLI, batched | tools | 3 | 24/24 | 100% | 22 s | 21–23 s | 65842 |
| 300 | Dec 16, built CLI, batched | prose | 3 | 24/24 | 100% | 131 s | 112–160 s | 103548 |
| 300 | Dec 16, built CLI, batched | mermaid | 3 | 22/24 | 99.9% | 142 s | 123–153 s | 109113 |
| 300 | Dec 16, built CLI, batched | dgm | 3 | 22/24 | 99.9% | 138 s | 130–144 s | 104281 |
| 300 | Dec 16, built CLI, batched | tools | 3 | 24/24 | 100% | 34 s | 34–34 s | 69507 |
| 12 | Dec 16, one call | prose | 3 | 24/24 | 100% | 23 s | 20–26 s | 64881 |
| 12 | Dec 16, one call | mermaid | 3 | 23/24 | 100% | 19 s | 18–20 s | 65037 |
| 12 | Dec 16, one call | dgm | 3 | 23/24 | 100% | 20 s | 20–22 s | 64758 |
| 12 | Dec 16, one call | tools | 3 | 24/24 | 100% | 18 s | 18–18 s | 64952 |
| 60 | Dec 16, one call | prose | 3 | 24/24 | 100% | 51 s | 50–52 s | 72873 |
| 60 | Dec 16, one call | mermaid | 3 | 24/24 | 100% | 43 s | 37–48 s | 72694 |
| 60 | Dec 16, one call | dgm | 3 | 23/24 | 99.8% | 42 s | 37–48 s | 71780 |
| 60 | Dec 16, one call | tools | 3 | 24/24 | 100% | 20 s | 18–24 s | 65726 |
| 300 | Dec 16, one call | prose | 3 | 22/24 | 98% | 137 s | 111–152 s | 104162 |
| 300 | Dec 16, one call | mermaid | 3 | 23/24 | 98% | 132 s | 117–140 s | 107258 |
| 300 | Dec 16, one call | dgm | 3 | 21/24 | 99.9% | 141 s | 129–150 s | 104239 |
| 300 | Dec 16, one call | tools | 3 | 24/24 | 100% | 31 s | 30–32 s | 69326 |

Per tier, exact answers across Dec 12, source CLI's runs (mean recall / mean precision):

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

Per tier, exact answers across Dec 16, built CLI, batched's runs (mean recall / mean precision):

| Services | Tier | prose | mermaid | dgm | tools |
|---:|---|---:|---:|---:|---:|
| 12 | direct | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) |
| 12 | impact | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 4/6 (100% / 94%) | 6/6 (100% / 100%) |
| 12 | route | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) |
| 12 | loops | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) |
| 12 | edits | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) |
| 60 | direct | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) |
| 60 | impact | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) |
| 60 | route | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) |
| 60 | loops | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) |
| 60 | edits | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) |
| 300 | direct | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) |
| 300 | impact | 6/6 (100% / 100%) | 5/6 (99.8% / 100%) | 5/6 (99.9% / 100%) | 6/6 (100% / 100%) |
| 300 | route | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) |
| 300 | loops | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) |
| 300 | edits | 3/3 (100% / 100%) | 2/3 (99.7% / 100%) | 2/3 (99.8% / 100%) | 3/3 (100% / 100%) |

Per tier, exact answers across Dec 16, one call's runs (mean recall / mean precision):

| Services | Tier | prose | mermaid | dgm | tools |
|---:|---|---:|---:|---:|---:|
| 12 | direct | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) |
| 12 | impact | 6/6 (100% / 100%) | 5/6 (100% / 97%) | 5/6 (100% / 97%) | 6/6 (100% / 100%) |
| 12 | route | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) |
| 12 | loops | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) |
| 12 | edits | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) |
| 60 | direct | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) |
| 60 | impact | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 5/6 (99% / 100%) | 6/6 (100% / 100%) |
| 60 | route | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) |
| 60 | loops | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) |
| 60 | edits | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) |
| 300 | direct | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) |
| 300 | impact | 5/6 (93% / 100%) | 5/6 (93% / 100%) | 5/6 (99.9% / 100%) | 6/6 (100% / 100%) |
| 300 | route | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) | 6/6 (100% / 100%) |
| 300 | loops | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) | 3/3 (100% / 100%) |
| 300 | edits | 2/3 (99.8% / 100%) | 3/3 (100% / 100%) | 1/3 (99.7% / 100%) | 3/3 (100% / 100%) |

### Run 1 (Dec 12, source CLI): [`structure-bench/run-2026-12-12`](structure-bench/run-2026-12-12) ([notes](structure-bench/run-2026-12-12/README.md))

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

### Run 2 (Dec 12, source CLI): [`structure-bench/run-2026-12-12-b`](structure-bench/run-2026-12-12-b)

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

### Run 3 (Dec 12, source CLI): [`structure-bench/run-2026-12-12-c`](structure-bench/run-2026-12-12-c)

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

### Run 4 (Dec 16, built CLI, batched): [`structure-bench/run-2026-12-16`](structure-bench/run-2026-12-16) ([notes](structure-bench/run-2026-12-16/README.md))

| Services | Arm | Exact | Mean recall | Mean precision | Session tokens | Tool calls | Time |
|---:|---|---:|---:|---:|---:|---:|---:|
| 12 | prose | 8/8 | 100% | 100% | 64668 | 2 | 20 s |
| 12 | mermaid | 8/8 | 100% | 100% | 65031 | 2 | 19 s |
| 12 | dgm | 7/8 | 100% | 98% | 64773 | 2 | 20 s |
| 12 | tools | 8/8 | 100% | 100% | 64938 | 4 | 19 s |
| 60 | prose | 8/8 | 100% | 100% | 73626 | 2 | 58 s |
| 60 | mermaid | 8/8 | 100% | 100% | 72564 | 2 | 42 s |
| 60 | dgm | 8/8 | 100% | 100% | 71038 | 2 | 38 s |
| 60 | tools | 8/8 | 100% | 100% | 65775 | 4 | 21 s |
| 300 | prose | 8/8 | 100% | 100% | 101679 | 2 | 121 s |
| 300 | mermaid | 8/8 | 100% | 100% | 110341 | 2 | 153 s |
| 300 | dgm | 8/8 | 100% | 100% | 103109 | 2 | 130 s |
| 300 | tools | 8/8 | 100% | 100% | 69600 | 4 | 34 s |

Answers that were not exact:

- `dgm-12` 12-impact-2: recall 100%, precision 83%

### Run 5 (Dec 16, built CLI, batched): [`structure-bench/run-2026-12-16-b`](structure-bench/run-2026-12-16-b)

| Services | Arm | Exact | Mean recall | Mean precision | Session tokens | Tool calls | Time |
|---:|---|---:|---:|---:|---:|---:|---:|
| 12 | prose | 8/8 | 100% | 100% | 64959 | 2 | 21 s |
| 12 | mermaid | 8/8 | 100% | 100% | 64827 | 2 | 17 s |
| 12 | dgm | 8/8 | 100% | 100% | 64787 | 2 | 18 s |
| 12 | tools | 8/8 | 100% | 100% | 65142 | 4 | 20 s |
| 60 | prose | 8/8 | 100% | 100% | 71819 | 2 | 42 s |
| 60 | mermaid | 8/8 | 100% | 100% | 71904 | 2 | 38 s |
| 60 | dgm | 8/8 | 100% | 100% | 70983 | 2 | 38 s |
| 60 | tools | 8/8 | 100% | 100% | 65901 | 4 | 23 s |
| 300 | prose | 8/8 | 100% | 100% | 107672 | 2 | 160 s |
| 300 | mermaid | 8/8 | 100% | 100% | 106810 | 2 | 123 s |
| 300 | dgm | 6/8 | 99.8% | 100% | 104716 | 2 | 140 s |
| 300 | tools | 8/8 | 100% | 100% | 69491 | 4 | 34 s |

Answers that were not exact:

- `dgm-300` 300-impact-1: recall 99.5%, precision 100%
- `dgm-300` 300-edits-1: recall 99.5%, precision 100%

### Run 6 (Dec 16, built CLI, batched): [`structure-bench/run-2026-12-16-c`](structure-bench/run-2026-12-16-c)

| Services | Arm | Exact | Mean recall | Mean precision | Session tokens | Tool calls | Time |
|---:|---|---:|---:|---:|---:|---:|---:|
| 12 | prose | 8/8 | 100% | 100% | 64768 | 2 | 21 s |
| 12 | mermaid | 8/8 | 100% | 100% | 64959 | 2 | 19 s |
| 12 | dgm | 7/8 | 100% | 98% | 64760 | 2 | 19 s |
| 12 | tools | 8/8 | 100% | 100% | 65114 | 4 | 21 s |
| 60 | prose | 8/8 | 100% | 100% | 72699 | 2 | 49 s |
| 60 | mermaid | 8/8 | 100% | 100% | 72831 | 2 | 42 s |
| 60 | dgm | 8/8 | 100% | 100% | 72141 | 2 | 43 s |
| 60 | tools | 8/8 | 100% | 100% | 65850 | 4 | 23 s |
| 300 | prose | 8/8 | 100% | 100% | 101294 | 2 | 112 s |
| 300 | mermaid | 6/8 | 99.7% | 100% | 110188 | 2 | 152 s |
| 300 | dgm | 8/8 | 100% | 100% | 105017 | 2 | 144 s |
| 300 | tools | 8/8 | 100% | 100% | 69430 | 4 | 34 s |

Answers that were not exact:

- `dgm-12` 12-impact-2: recall 100%, precision 83%
- `mermaid-300` 300-impact-1: recall 99%, precision 100%
- `mermaid-300` 300-edits-1: recall 99%, precision 100%

### Run 7 (Dec 16, one call): [`structure-bench/run-2026-12-16-d`](structure-bench/run-2026-12-16-d) ([notes](structure-bench/run-2026-12-16-d/README.md))

| Services | Arm | Exact | Mean recall | Mean precision | Session tokens | Tool calls | Time |
|---:|---|---:|---:|---:|---:|---:|---:|
| 12 | prose | 8/8 | 100% | 100% | 64897 | 2 | 21 s |
| 12 | mermaid | 8/8 | 100% | 100% | 65129 | 2 | 20 s |
| 12 | dgm | 7/8 | 100% | 98% | 64783 | 2 | 20 s |
| 12 | tools | 8/8 | 100% | 100% | 64982 | 3 | 18 s |
| 60 | prose | 8/8 | 100% | 100% | 72730 | 2 | 50 s |
| 60 | mermaid | 8/8 | 100% | 100% | 73146 | 2 | 45 s |
| 60 | dgm | 7/8 | 99.5% | 100% | 71197 | 2 | 37 s |
| 60 | tools | 8/8 | 100% | 100% | 65694 | 3 | 18 s |
| 300 | prose | 8/8 | 100% | 100% | 106872 | 3 | 152 s |
| 300 | mermaid | 7/8 | 95% | 100% | 107723 | 2 | 138 s |
| 300 | dgm | 8/8 | 100% | 100% | 105530 | 2 | 150 s |
| 300 | tools | 8/8 | 100% | 100% | 69392 | 3 | 31 s |

Answers that were not exact:

- `dgm-12` 12-impact-2: recall 100%, precision 83%
- `dgm-60` 60-impact-1: recall 96%, precision 100%
- `mermaid-300` 300-impact-2: recall 57%, precision 100%

### Run 8 (Dec 16, one call): [`structure-bench/run-2026-12-16-e`](structure-bench/run-2026-12-16-e)

| Services | Arm | Exact | Mean recall | Mean precision | Session tokens | Tool calls | Time |
|---:|---|---:|---:|---:|---:|---:|---:|
| 12 | prose | 8/8 | 100% | 100% | 64859 | 2 | 20 s |
| 12 | mermaid | 8/8 | 100% | 100% | 64966 | 2 | 18 s |
| 12 | dgm | 8/8 | 100% | 100% | 64708 | 2 | 20 s |
| 12 | tools | 8/8 | 100% | 100% | 65034 | 3 | 18 s |
| 60 | prose | 8/8 | 100% | 100% | 73258 | 2 | 52 s |
| 60 | mermaid | 8/8 | 100% | 100% | 71784 | 2 | 37 s |
| 60 | dgm | 8/8 | 100% | 100% | 71854 | 2 | 40 s |
| 60 | tools | 8/8 | 100% | 100% | 65727 | 3 | 19 s |
| 300 | prose | 6/8 | 95% | 100% | 100582 | 2 | 111 s |
| 300 | mermaid | 8/8 | 100% | 100% | 105815 | 2 | 117 s |
| 300 | dgm | 6/8 | 99.8% | 100% | 102728 | 2 | 129 s |
| 300 | tools | 8/8 | 100% | 100% | 69300 | 3 | 30 s |

Answers that were not exact:

- `prose-300` 300-impact-2: recall 57%, precision 100%
- `prose-300` 300-edits-1: recall 99.5%, precision 100%
- `dgm-300` 300-impact-1: recall 99.5%, precision 100%
- `dgm-300` 300-edits-1: recall 99.5%, precision 100%

### Run 9 (Dec 16, one call): [`structure-bench/run-2026-12-16-f`](structure-bench/run-2026-12-16-f)

| Services | Arm | Exact | Mean recall | Mean precision | Session tokens | Tool calls | Time |
|---:|---|---:|---:|---:|---:|---:|---:|
| 12 | prose | 8/8 | 100% | 100% | 64886 | 2 | 26 s |
| 12 | mermaid | 7/8 | 100% | 98% | 65017 | 2 | 20 s |
| 12 | dgm | 8/8 | 100% | 100% | 64783 | 2 | 22 s |
| 12 | tools | 8/8 | 100% | 100% | 64841 | 3 | 18 s |
| 60 | prose | 8/8 | 100% | 100% | 72632 | 2 | 52 s |
| 60 | mermaid | 8/8 | 100% | 100% | 73151 | 2 | 48 s |
| 60 | dgm | 8/8 | 100% | 100% | 72290 | 2 | 48 s |
| 60 | tools | 8/8 | 100% | 100% | 65758 | 3 | 24 s |
| 300 | prose | 8/8 | 100% | 100% | 105032 | 2 | 147 s |
| 300 | mermaid | 8/8 | 100% | 100% | 108237 | 2 | 140 s |
| 300 | dgm | 7/8 | 99.9% | 100% | 104460 | 2 | 146 s |
| 300 | tools | 8/8 | 100% | 100% | 69286 | 3 | 32 s |

Answers that were not exact:

- `mermaid-12` 12-impact-2: recall 100%, precision 83%
- `dgm-300` 300-edits-1: recall 99.5%, precision 100%
