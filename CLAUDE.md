# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Tinyscape turns a YAML description of infrastructure into an isometric SVG/PNG diagram. One engine (`packages/core`) is shared by a CLI, a Svelte web editor and a VitePress docs site. `PLAN.md` is the design doc and roadmap. Its milestone notes (§14–§20) record design decisions and gotchas, so read the relevant section before changing a subsystem.

## Commands

Node ≥ 23.6 (TypeScript runs directly, with no build step) and pnpm (`npm i -g pnpm`, since corepack isn't shipped).

```bash
pnpm install
pnpm test:run                    # all Vitest projects, single run (pnpm test = watch)
pnpm test:run -u                 # accept intentional golden snapshot changes
pnpm vitest run packages/core/src/layout/route.test.ts   # one file
pnpm vitest run --project core -t "rotation"             # one project / test name
pnpm lint                        # Biome lint + format check (pnpm format to fix)
pnpm typecheck                   # tsc per package; web uses svelte-check --fail-on-warnings
pnpm dev                         # web editor, http://localhost:5173
pnpm e2e                         # Playwright (CHROMIUM_PATH=/usr/bin/chromium for a system browser)
pnpm docs:build                  # generates + builds docs; fails if any docs diagram has a problem
node packages/cli/src/main.ts render examples/showcase.yaml -o /tmp/out.svg   # run the CLI
```

CI (`.github/workflows/ci.yml`) runs lint, typecheck, test:run, docs:build, e2e as a separate job, and a `package` job that installs the packed tarballs and runs the CLI on Node 22.12 and 24. Releases use Changesets: `pnpm changeset` to describe a change; `.github/workflows/release.yml` opens the release PR and publishes.

## Architecture

Dependency direction: `core` ← `icons` / `fonts` ← `cli` / `web` ← `docs`. `core` never imports from the others. In the workspace, packages export their `src/*.ts` directly (no build step). Only for npm, `pnpm build:packages` compiles core, icons, fonts and cli (published as `tinyscape`) to `dist/`, and each package's `publishConfig` points the published `exports`/`bin` there (PLAN.md §27).

**Core pipeline** (`packages/core/src/compile.ts` is the entry point): `parse/` (YAML → value + `SourceMap` of path → text range) → `dsl/schema.ts` (Zod validation) → `resolve/` (defaults, catalogue types, icon refs, group tree, semantic checks → `Model`) → `layout/place.ts` (ELK auto-layout plus pinned `at:` positions on an integer grid) → `layout/route.ts` (obstacle-avoiding link routes) → `scene/` (isometric projection in `iso.ts`, draw-order `depth.ts`, labels, notes, themes) → `render/svg.ts` (scene → self-contained SVG string). `edit/` holds the edit operations.

Invariants the design depends on:

- **The YAML text is the only source of truth.** Drag-and-drop, the icon picker, the theme picker, "Pin all" and `tinyscape freeze` all go through `applyEdit` (`edit/ops.ts`), which returns one minimal, comment-preserving `TextChange` (a CodeMirror-compatible `{from, to, insert}`). That makes each action one editor transaction and one undo step. The preview never holds state the text doesn't.
- **Core has no DOM and no Node APIs.** Biome enforces `noNodejsModules` in `packages/core/src` (tests excepted). Platform input such as icons comes in through the injected `IconProvider` (`resolve/icons.ts`). The implementations are `nodeIconProvider` (`cli/src/icons.ts`) and `browserIconProvider` (`web/src/lib/browser-icons.ts`).
- **Output is deterministic:** the same input gives byte-identical SVG in Node and the browser. `core/src/golden.test.ts` renders every `examples/*.yaml` to `core/src/__golden__/*.svg`, and every `examples/invalid/*.yaml` to a diagnostics `.txt` snapshot. A change to rendering, layout or routing changes these goldens. Review the diffs, then update with `-u`. A new example file automatically becomes a golden fixture, a docs gallery entry and a web gallery entry.
- **One schema definition.** The Zod schema in `dsl/schema.ts` generates the JSON Schema (`dslJsonSchema()`). That JSON Schema drives editor autocomplete and hover docs, the CLI's `schema` command and the generated docs reference. A core test requires every key to have a description (including its default). Write code samples in descriptions in backticks, because VitePress treats a trailing `{…}` as attributes.
- **Diagnostics** have stable codes (`core/src/diagnostics.ts`), which are never renumbered or reused. Each one carries an exact text range from the `SourceMap`. Every code must be documented in `docs/diagnostics.md`, the single copy, which the docs site includes. The engine is best-effort: it repairs or skips the bad part and still renders when it can.

**Web** (`packages/web`, Svelte 5 + CodeMirror 6): the whole pipeline runs in `compile.worker.ts`, with the debounced, latest-result-wins client in `compiler.ts`. Gotcha: elkjs inside a Web Worker overwrites `self.onmessage`, so any worker that runs the engine must use `addEventListener` and ignore messages that aren't its own. Drag hit-testing uses `data-id` attributes on SVG groups and the `layoutInfo()` result. Share links store the deflated YAML in the URL fragment (`share.ts`). The service worker comes from the custom `pwa-plugin.ts`, which only registers in production builds. Unit tests run in Node (`src/**/*.test.ts`), and the Playwright specs are in `e2e/`.

**Icons** (`packages/icons`): pack format and loaders, and vendor zip conversion for AWS, Azure and Google Cloud icons, which are never bundled for licensing reasons. `packs/*.js` is generated by `pnpm --filter @tinyscape/icons build:packs` from pinned upstream packages. Don't edit it by hand.

**Fonts** (`packages/fonts`): labels are measured with Inter's exact metrics (`core/src/text/measure.ts` + the generated `metrics.ts`: advances, GPOS kerning classes, arrow ligatures), so anything that draws labels must use the bundled Inter: the web app registers it (`./browser`), CLI PNGs pass its TTFs to resvg (`./node`), and SVG exports embed it via core's pure `embedFonts(svg, faces)`. `files/`, `src/faces.ts` and `core/src/text/metrics.ts` are generated by `pnpm --filter @tinyscape/fonts build:fonts` from the pinned `@fontsource/inter`; don't edit them by hand. Golden SVGs don't embed fonts. PLAN.md §21 has the details (including why the TTFs get typographic names added).

**Docs** (`packages/docs`): `scripts/generate.ts` runs before dev and build. It generates the DSL reference, the built-in types page, the examples and theme previews (that output is gitignored). It also pre-renders every ` ```yaml diagram ` block in the guides.

## Conventions

- Biome: 2-space indent, double quotes, semicolons, 100-column lines. Markdown, YAML, `__golden__` and the generated `packages/icons/packs`, `packages/fonts/src/faces.ts` and `core/src/text/metrics.ts` are excluded.
- TS is strict, with `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and `verbatimModuleSyntax`. Write imports with explicit `.ts` extensions and use `import type` for types.
