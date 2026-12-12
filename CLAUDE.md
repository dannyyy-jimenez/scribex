# dgm: notes for agents

- `pnpm test` runs vitest, including property tests. Also run `pnpm typecheck`. Run the tests a few
  times after layout changes, because the property tests are randomised.
- `pnpm dgm <cmd>` runs the CLI from source; `pnpm bench` regenerates docs/bench.md.
- The engine packages (core, layout, render-svg, web) must stay zero-dependency, DOM-free and
  deterministic. They must be Workers-safe: no `Math.random`, no Node APIs.

## Diagrams: follow docs/DESIGN.md

Every diagram you produce, whether an example, a doc image or one requested by the user, must follow
the design system in `docs/DESIGN.md`:

- use the semantic role palette, `Title | description` labels and dashed groups for boundaries;
- choose the reading direction deliberately;
- avoid sketchy styling, decoration and rainbow colours.

Always run the QA loop: lint, render to PNG, **visually inspect**, fix, then render again. Only
deliver a diagram after the rendered output meets the standard. Valid source is not proof of a
good picture.
