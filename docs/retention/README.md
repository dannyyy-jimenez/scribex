# How much of a diagram survived a shrinking handoff?

[Scores by round](results.md) · [Source](fixture.dgm) · [dgm](dgm.svg) · [ELK](elk.svg) · [Dagre](dagre.svg) · [Recorded responses](responses.json)

**One exploratory run.** All three initial readers recovered 12 names and 15 directed edges. After four handoffs all three chains still named every component. The dgm chain reproduced the graph exactly. The Dagre chain added two links. The ELK chain guessed eight incorrect links and missed six.

These are fresh-agent summaries with progressively smaller character budgets. The separate CLI session could not authenticate, so no native context compaction count is available. The test cannot distinguish round effects from budget effects. No claim of engine superiority follows from a single chain per layout.

## Procedure

1. Render the same fixture using three layout engines, the same node sizes, roles, SVG renderer and font. Rasterize at natural size. No engine name in the input. This isolates geometry, with some canvas size variation.
2. A separate fresh-context subagent for each layout viewed its PNG once. It transcribed the edges and wrote a compact handoff. Each subsequent reader received only the preceding handoff, with no files or tools. Across all three arms there were 19 fresh readers, including the original three. At round three, readers were separately asked to list all names before compressing again. At round four onward readers were asked to give their best guesses. Guesses can recover a fact by chance.
3. The requested ASCII budgets were 145, 110, 80, 55, 34 and 20. Stop each chain at its first name failure. Text beyond the cap was cut before forwarding. One exception was the ELK handoff at the 80-character step, forwarded at 81 characters with the full word “truncated”. The 110-character cutoff clipped the last two edges in both the ELK and Dagre chains. The dgm chain happened to use a shorter encoding. Subsequent readers got text only, so those differences reflect summarizer choices.
4. Score the exact case-sensitive names explicitly reproduced in the answer or accompanying summary and the directed edges in the reconstruction. List order is irrelevant. Unknowns earn no credit. A perfect graph requires every name and every edge with zero invented edges. Titles, coordinates, appearance and group membership were outside this task. The alphabetical names with unique initials simplify compression.

Run `pnpm bench:retention` to regenerate the SVGs and rescore the recorded, normalized outputs. Repeated equivalent answers share an entry. The second string of each step is the outgoing text before clipping. Rescoring does not call a model.

For a follow-up, use multiple unfamiliar graphs with repeated initials, randomize the layout assignment, hold budgets constant across rounds, and separately measure native compaction events. Probe a fork at each checkpoint so answers cannot refresh the primary context. Compare against a recovery arm that retains only the diagram ID and commit key and uses `diagram_at` to retrieve the exact source. A versioned source is the reliable handoff for graph edits.
