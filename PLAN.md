# Tinyscape — PLAN (v2, clean rewrite)

## 1. What we're building

A tool that turns a **YAML description of infrastructure** into a Cloudcraft-style **isometric diagram**, with:

- **Automatic layout**, plus fine-tuning by setting `at:` coordinates on any node.
- **Drag-and-drop editing** in the preview. Every drag is written back into the YAML as a minimal text edit that keeps comments and formatting.
- **Two front ends sharing one engine**: a web app (installable as a PWA) and a CLI for CI/docs pipelines. The design leaves room for a desktop app later (§12).
- **Icon packs**: bundled, permissively licensed packs (Font Awesome Free, Kubernetes, …) plus user-supplied packs and one-off icons.
- Export to self-contained **SVG** and **PNG**.

The goal is to publish it for others to use (e.g. Tiny Tool Town), so polish, docs, examples and licensing are in scope.

### Guiding principles

1. **The YAML text is the single source of truth.** The preview never holds state the text doesn't. Drags, palette drops and context-menu actions all produce _text edits_. One consequence: the editor's undo history is the app's only undo stack.
2. **The engine is a pure TypeScript library with no DOM.** Any input that comes from the platform (icons, fonts, files) is injected through an interface.
3. **Rendering doesn't depend on the preview.** The core produces a complete, self-contained SVG string, and export reuses that exact output. Nothing is scraped from the live DOM.
4. **Results are deterministic.** The same input gives byte-identical SVG in the browser and in Node. That's what makes golden tests and CI rendering trustworthy.
5. **One definition of the schema.** The Zod schema generates the JSON Schema, which drives editor autocomplete, hover docs and the VS Code YAML extension.

---

## 2. Technology decisions

### 2.1 Stack

| Area         | Choice                                                                                           | Why                                                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Monorepo     | **pnpm workspaces**                                                                              | Fast, strict dependency isolation, good workspace protocol                                                                                |
| Language     | TypeScript, `strict: true` everywhere                                                            |                                                                                                                                           |
| Lint/format  | **Biome**                                                                                        | One fast tool instead of ESLint + Prettier                                                                                                |
| Tests        | **Vitest** (unit/golden), **Playwright** (e2e, visual)                                           |                                                                                                                                           |
| Validation   | **Zod 4** (+ `z.toJSONSchema`)                                                                   |                                                                                                                                           |
| YAML         | **`yaml`** (eemeli)                                                                              | CST, source ranges, comment-preserving edits                                                                                              |
| Layout       | **`elkjs`** (lazy-loaded, run in a Web Worker)                                                   | Compound (nested) graphs, layered layout                                                                                                  |
| Editor       | **CodeMirror 6** + `codemirror-json-schema` (YAML mode)                                          | Schema autocomplete, hover, lint                                                                                                          |
| UI framework | **Svelte 5**                                                                                     | The UI is thin (the core renders the SVG). Svelte gives small bundles and simple reactivity. Easy to swap because it touches very little. |
| PNG (Node)   | **`@resvg/resvg-js`**                                                                            | Fast and deterministic, no headless browser                                                                                               |
| Release      | **Changesets** (npm packages), static hosting for the web app (Cloudflare Pages or GitHub Pages) |                                                                                                                                           |

---

## 3. Repository layout

```
packages/
  core/       @tinyscape/core   pure TS: parse → resolve → layout → scene → svg; edit ops
  icons/      @tinyscape/icons  icon pack format, loader, bundled packs, pack build scripts
  cli/        @tinyscape/cli    `tinyscape` command (Node)
  web/        Svelte + Vite app (PWA)
examples/     example diagrams: docs gallery and golden-test fixtures
docs/         user docs (DSL reference generated partly from the schema)
```

Dependency direction: `core` ← `icons` ← `cli` / `web`. `core` never imports from the others.

---

## 4. The DSL (version 1, fresh design)

### 4.1 Example

```yaml
version: 1
title: Checkout platform

settings:
  view: { rotation: 0 } # 0 | 90 | 180 | 270, rotates the whole scene
  grid: { style: technical } # none | simple | technical
  layout: { direction: east, spacing: 2, groupPadding: 1 }
  canvas: { padding: 2 } # or { at: [x, y], size: [w, h] } to force bounds
  theme: light # light | dark | <custom theme name>

icons:
  packs:
    fa: builtin:fontawesome-free
    k8s: builtin:kubernetes
    acme: ./icons/acme # folder, or URL to a pack.json
  aliases:
    db: fa:solid/database

types:
  api:
    shape: box
    size: [2, 2]
    height: 1
    color: "#3b82f6"
    icon: { src: fa:solid/server, faces: [top] }

groups:
  cloud: { label: AWS eu-west-1, style: region }
  vpc: { in: cloud, label: VPC }
  public: { in: vpc, label: Public subnet }
  private: { in: vpc, label: Private subnet, at: [0, 6] } # pinned inside vpc

resources:
  lb: { type: loadbalancer, in: public }
  web: { type: api, in: public }
  db: { type: database, in: private, at: [4, 1], icon: "@db" }
  cache: { type: cache, in: private }

links:
  - lb -> web
  - web -> db
  - { from: web, to: cache, label: sessions, style: dashed }

notes:
  panel: right
  items:
    - { attachTo: db, text: "Multi-AZ, nightly snapshots" }
```

### 4.2 Rules

- **Single id namespace.** Group ids and resource ids must all be unique across the document, and duplicates are an error. Links and notes can therefore refer to anything by id without a disambiguating `kind`.
- **Flat maps with `in:` for nesting.** Groups nest to any depth through `in:`. Flat maps (rather than nested `children:` blocks) were chosen deliberately: moving a node to another group, by hand or by drag-drop, is a **one-line edit** instead of cutting and pasting a YAML block. Cycles in `in:` are an error.
- **`at` is optional and relative to the parent group** (or to the world origin at top level).
  - Node without `at`: **auto-placed** by layout.
  - Node with `at`: **pinned**. Layout treats it as fixed.
  - Moving a group never requires editing its children.
- **Group `size` is optional.** If omitted, the group auto-fits its children plus `groupPadding`. If given, children must fit, and an error is reported if they don't.
- **Footprints within the same parent may not overlap** (error). This guarantees a valid draw order (§6.3).
- **Links**
  - String shorthand: `a -> b`, `a <-> b`, `a -- b` (no arrow). Object form: `{ from, to, label, style, arrow, route, via, fromSide, toSide, color, id }`.
  - Default link id is `from->to`. If the same pair is linked twice, each link needs an explicit `id`.
  - `route: orthogonal | straight` (default orthogonal). `via:` gives absolute grid cells the route passes through, in order.
  - `fromSide` / `toSide`: `left | right | back-left | back-right`, named as they look on screen (view-relative, like icon faces). `left`/`right` are the visible front sides.
- **Shapes:** `box`, `cylinder`, `plane` (flat area on the ground), `decal` (icon standing upright and facing the viewer, or lying on the ground).
- **Faces for icons** are named as they appear on screen: `top | left | right | all`. Values are view-relative, so they behave intuitively when the view is rotated.
- **Visual resolution order:** resource fields → `types.<type>` → built-in catalog defaults.
- **Icon references:** `pack:path` (e.g. `fa:solid/database`), `@alias`, a relative path, an `https:` URL or a `data:` URI.

### 4.3 Diagnostics

Every diagnostic is `{ severity, code, message, path, range, hint? }`:

- `code` is stable (e.g. `E_UNKNOWN_REF`, `E_FOOTPRINT_OVERLAP`, `W_ICON_NOT_FOUND`), and each code is documented in `docs/diagnostics.md`.
- `range` is **exact**. The parse step keeps a map from schema path to YAML node range, so every Zod or semantic error points at the offending text.

---

## 5. Core engine (`packages/core`)

### 5.1 Public API

```ts
compile(text: string, opts: CompileOptions): Promise<CompileResult>
//   CompileResult = { svg, scene, model, diagnostics, sourceMap, layout }

applyEdit(text: string, op: EditOp, ctx: CompileResult): TextChange[]
//   TextChange = { from, to, insert }  (CodeMirror-compatible)

screenToGrid(point, ctx): GridPoint   // inverse projection onto the ground plane
dslJsonSchema(): JSONSchema
```

`CompileOptions` carries the injected platform services: an `IconProvider` (resolves and loads icon SVGs), a `FontMetrics` provider, and the `LayoutEngine` (ELK running in-process or in a worker).

### 5.2 Pipeline stages (one folder each, each separately tested)

1. **`parse/`**: `yaml.parseDocument` → JS value + `SourceMap` (path → range) + YAML diagnostics.
2. **`schema/`**: Zod validation. Issues are mapped to ranges through the `SourceMap`. Also generates the JSON Schema.
3. **`resolve/`**: applies defaults, merges `types`, resolves icon references (async through `IconProvider`), builds the group tree, and runs semantic checks (unknown refs, cycles, duplicate ids, link id clashes, note attachments). Output: `Model`.
4. **`layout/`**: placement and link routing (§6). Output: integer grid positions for every node, group sizes, and link polylines.
5. **`scene/`**: converts the laid-out model into drawing primitives (polygons, ellipse arcs, paths, text, icon uses), each tagged with a `layer`, a `depth` and the node `id` it belongs to. Projection maths lives in `scene/iso.ts`: one module for the projection constants and view rotation.
6. **`render/svg.ts`**: scene → SVG string.
   - Icons are emitted once as `<symbol>` and placed with `<use>`, so the file is self-contained.
   - Every node's elements are wrapped in `<g data-id="…">` for hit-testing.
   - Font embedding is optional (a subset WOFF2).
7. **`edit/`**: edit operations (§7).
8. **`text/`**: label measurement from a bundled font's metrics table. This gives identical results in Node and the browser, with no dependency on canvas `measureText`.

### 5.3 Performance

- In the web app the whole pipeline runs in a **Web Worker**. The UI thread only applies the SVG string and handles input.
- Layout results are cached by a structural hash (nodes, `in`, `at`, sizes, links), so editing a label doesn't re-run ELK.
- `elkjs` is loaded lazily, only when some node is actually unpinned. **Gotcha (found in M2):** loaded inside a Web Worker, `elk.bundled.js` replaces `self.onmessage` with its own dispatcher. Any worker that runs the engine must listen with `addEventListener` and ignore foreign messages (see `compile.worker.ts`).
- ELK's hierarchical mode dominates layout time (M0: ~50 ms at 20 resources, ~300 ms at 100, ~3 s at 300). Above a threshold (start at ~120 resources, tune later) the engine switches to `SEPARATE_CHILDREN`, which took ~110 ms at 300 resources but ignores cross-group edges when placing nodes. The UI should show an indicator while a layout is running.

---

## 6. Layout, routing and draw order

### 6.1 Placement

Layout runs in **ground-plane grid space** (2D, integer cells). Projection to isometric happens afterwards.

1. Build a compound graph: groups are compound nodes, resources are leaves, and links are edges (between leaves, crossing group borders where needed).
2. Run ELK `layered` with `hierarchyHandling: INCLUDE_CHILDREN` (or `SEPARATE_CHILDREN` for large diagrams, §5.3), using the `settings.layout` direction and spacing, plus `considerModelOrder: NODES_AND_EDGES` so document order breaks ties. Groups with no internal edges use `rectpacking` instead. Pinned nodes are still passed to ELK so their edges shape the layout, but ELK's position for them is discarded.
3. **Pinned nodes are hard constraints.**
   - Within each parent, pinned children are placed first and become obstacles.
   - Unpinned children take ELK's relative arrangement, which is then **snapped to integer cells** and nudged to the nearest free cell. A deterministic spiral search, in document order, resolves any collisions.
4. Group sizes are computed bottom-up from children plus padding, unless `size` is given.
5. **Determinism:** inputs are always fed to ELK in document order, and golden tests assert that identical input gives identical output.

**Stability caveat:** adding a node can reshuffle unpinned siblings. Two mitigations: dragging a node pins it (§7), and a **"Pin all"** command (CLI: `tinyscape freeze`) writes every computed `at` into the YAML.

### 6.2 Link routing

- Routing runs in the **view frame** (after rotation), because which faces are visible depends on the view. Arrowheads into a solid must land on a visible (front) edge. M1's simple router guarantees this by wrapping round the side of the target, and the A* router must keep the guarantee (it's a property test in `route.test.ts`).
- **Orthogonal routes** use A* on the cell grid. Resource footprints are obstacles; group borders are not. Cost is length + a turn penalty + a penalty for crossing an existing link.
- Links leave and enter on the sides of a footprint (left/right/top/bottom). The side is chosen by the router, or set with `fromSide` / `toSide`.
- `via:` waypoints are routed segment by segment.
- `straight` routes are a direct line clipped to the footprint edges.

### 6.3 Draw order (the classic isometric problem)

Links are drawn **on the ground plane**, like Cloudcraft does. That allows a simple, correct layered scheme:

1. **Floor layer**, in order: grid → group planes (outer to inner) → `plane` shapes → links and arrowheads → ground labels and decals.
2. **Solids layer**: boxes, cylinders and upright decals, **depth-sorted**.
   - Solids sit on the ground with axis-aligned footprints that don't overlap. A is behind B if, in the rotated view frame, `A.maxX ≤ B.minX` or `A.maxY ≤ B.minY`.
   - Topologically sort the pairs whose screen bounding boxes overlap. Non-overlapping footprints guarantee there are no cycles.
   - This logic gets heavy unit tests, including every view rotation.
3. **Overlay layer**: screen-facing labels, note markers, selection and drag feedback (feedback is preview-only and never exported).

Raised links and stacked objects (`z`) are explicitly out of scope for v1 (§12).

---

## 7. Drag-and-drop editing

All of these are pure functions in `core/edit`. Each takes the current text plus the compile context and returns minimal `TextChange[]` built through the `yaml` CST, so comments, key order and the existing flow/block style are preserved.

| Operation                     | Text effect                                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------- |
| `move(id, at)`                | Sets or updates `at:` (relative to the current parent). Pins the node.                            |
| `reparent(id, newParent, at)` | Updates or removes `in:` and sets the relative `at:`                                              |
| `unpin(id)`                   | Removes `at:`                                                                                     |
| `resizeGroup(id, size)`       | Sets `size:`                                                                                      |
| `add(resource, parent, at)`   | Inserts a new entry into `resources:` with a unique generated id                                  |
| `delete(id)`                  | Removes the entry and lists links/notes that would dangle, so the UI can offer to remove them too |
| `link(from, to)`              | Appends `from -> to` to `links:`                                                                  |
| `pinAll()`                    | Writes every computed `at`                                                                        |

**Interaction design:**

- **During a drag**, the UI translates only that node's `<g>`, and shows a snapped ghost footprint coloured valid or invalid (overlap, out of bounds). Hovering a group highlights it as a reparent target. Nothing is written until the drop.
- **On drop**, the app calls `applyEdit` and dispatches the changes as **one CodeMirror transaction**. Undo/redo then works in both the editor and the preview with no extra machinery. The worker recompiles and the preview updates.
- **Selection sync**: clicking a node selects its YAML entry in the editor, and moving the cursor in the editor highlights the node in the preview.
- **Later in the roadmap**: a resource palette (drag a new resource in). Group resize handles came in M3; drawing links by dragging, and rerouting them with draggable joints, in M6 (§22).

Every edit op is unit-tested on fixture texts (before → after), including texts with comments, flow maps and odd indentation.

---

## 8. Icons (`packages/icons`)

### 8.1 Pack format

A pack is either:

- a **folder of SVG/PNG files**, where the id is the relative path without extension (the CLI scans it directly, and the web app accepts it as a folder upload), or
- a **`pack.json`** with `{ name, version, license, attribution, homepage, icons: { id: { file, tags?, monochrome? } } }` next to the files. This form is required for packs loaded by URL in the web app.

**Monochrome icons** (e.g. Font Awesome) are recoloured through `color` / `iconColor`. Multi-colour vendor icons are rendered as-is.

### 8.2 Sources per platform

| Platform | Sources                                                                                   |
| -------- | ----------------------------------------------------------------------------------------- |
| Web      | bundled packs, packs loaded by URL, packs uploaded as zip or folder (stored in IndexedDB) |
| CLI      | bundled packs, local folders, URL packs (`--icon-pack name=path`)                         |

### 8.3 What ships bundled — licensing

Only packs whose licence clearly allows redistribution are bundled:

- **Font Awesome Free**: icons CC BY 4.0, so attribution is required.
- **Kubernetes community icons**.
- Possibly **Simple Icons** (CC0) for brand logos. Trademarks still apply.

Every pack's licence and attribution is shown on an in-app **Credits** page. Exported SVGs can include a `<metadata>` attribution block.

**AWS, Azure and GCP architecture icons** are free to use _in diagrams_, but whether they may be _redistributed inside a tool_ is unclear. Plan: provide a `tinyscape icons import <vendor> <downloaded-zip>` command that converts the user's own official download into a pack. Bundle them only after confirming each vendor's current terms (§11).

### 8.4 Picker UI

The picker lets users search across all loaded packs by id and tags, preview icons, and insert a reference or alias at the cursor. Dragging an icon onto a node sets its `icon:`.

---

## 9. Front ends

### 9.1 CLI (`tinyscape`)

```
tinyscape render arch.yaml -o arch.svg            # format from extension: .svg | .png
tinyscape render arch.yaml -o arch.png --scale 2 --theme dark
tinyscape render arch.yaml --watch
tinyscape validate arch.yaml                      # non-zero exit on errors; --format json for CI
tinyscape freeze arch.yaml                        # pin all positions (rewrites the file; --stdout prints instead)
tinyscape schema > tinyscape.schema.json         # for VS Code yaml.schemas
tinyscape icons import aws ./Asset-Package.zip -o ./icons/aws
```

PNG output goes through resvg with the bundled font. Distributed on npm (`npx @tinyscape/cli`). A ready-made GitHub Action is a stretch goal.

### 9.2 Web app (`packages/web`)

- Split view (resizable): CodeMirror YAML editor ↔ preview with pan/zoom (wheel, pinch, space-drag) and fit-to-content.
- The editor gets schema autocomplete, hover docs, lint ranges and code actions for common fixes (e.g. "create missing group").
- Export: SVG (the core string), and PNG (core string → `<img>` → canvas). Icons are already inlined, so there are no CORS problems.
- Open and save use the File System Access API where available, with upload/download as the fallback. Autosave goes to IndexedDB.
- **Share link**: YAML compressed (deflate + base64url) into the URL fragment, so no backend is needed. Large diagrams get a warning about URL length.
- Example gallery, built-in DSL reference, light/dark UI.
- Installable PWA that works offline.
- Platform access sits behind a `Platform` interface (files, storage, icon folders, watching), with a web implementation. This interface is the seam for a future desktop shell (§12).

---

## 10. Testing strategy

| Level       | What                                                                                                                                                 | Tool           |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Unit        | parse/source map, schema → range mapping, resolve semantics, depth sort (all rotations), A* router, snapping and collision resolution, every edit op | Vitest         |
| Golden      | each `examples/*.yaml` → SVG snapshot, plus diagnostics snapshot for the `examples/invalid/*` fixtures                                               | Vitest         |
| Determinism | the same fixture compiled twice, and in Node vs jsdom/browser, gives identical output                                                                | Vitest         |
| Visual      | PNG of the golden fixtures, compared with pixelmatch within a tolerance                                                                              | Vitest + resvg |
| E2E         | type → preview updates; drag → YAML changes; undo restores both; export downloads; share link round-trips                                            | Playwright     |
| CLI         | render, validate exit codes, freeze rewrite                                                                                                          | Vitest (execa) |

CI (GitHub Actions) runs lint, typecheck, unit/golden and e2e on every PR.

---

## 11. Milestones

Each milestone ends with something usable. The three riskiest pieces are spiked first.

**M0: Scaffold and spikes** ✅ done, findings in §14

- Set up the pnpm monorepo, Biome, tsconfig, Vitest and CI.
- Spike A: a comment-preserving `at:` edit with the `yaml` CST, written as a CodeMirror transaction.
- Spike B: ELK compound layout snapped to the grid, with pinned nodes.
- Spike C: depth sort of solids across all four rotations.
- _Exit:_ the spikes either confirm the approach or change this plan (record any changes here).

**M1: Static core and CLI** ✅ done, notes in §15

- parse → schema → resolve → placement → scene → SVG.
- Shapes, grid, labels, straight/L-shaped links, `builtin:` and URL icons.
- CLI `render`/`validate`/`schema`.
- _Exit:_ the examples render from the CLI and the golden tests pass.
- _Changed from the original plan:_ ELK placement (from Spike B) was promoted in M1 instead of rejecting unpinned nodes until M4, because it was already working and tested.

**M2: Web editor** ✅ done, notes in §16

- CodeMirror with schema autocomplete and exact diagnostics, worker pipeline, pan/zoom.
- SVG/PNG export, autosave, open/save.
- _Exit:_ the old app's workflow is fully covered.

**M3: Drag-and-drop** ✅ done, notes in §17

- move/reparent/unpin/resize, snapped ghost and validity feedback, single undo stack, selection sync.
- _Exit:_ the Playwright drag/undo suite passes, and comments survive every edit op.

**M4: Auto layout and routing** ✅ done, notes in §18

- ELK placement exists since M1. M4 work: quality with pinned nodes, `settings.layout.direction`, `freeze`/"Pin all".
- A* orthogonal routing with obstacle avoidance and link separation (M1's wrap-around routes can run long and overlap each other), `via`, `fromSide`/`toSide`.
- Label collision avoidance (link labels currently sit at the path midpoint, even when that's under a box).
- _Exit:_ a diagram with no `at:` at all looks good, and pinning one node doesn't disturb the others unexpectedly.

**M5: Icons** ✅ done, notes in §19

- Pack format, bundled Font Awesome Free and Kubernetes, custom folder/URL/zip packs, picker, Credits page, `icons import`.

**M6: Polish and publish** 🚧 in progress, notes in §20–§24

- Notes overlay (`notes:` in §4.1), which wasn't scheduled in any earlier milestone.
- Themes, example gallery, docs site (DSL reference generated from the schema), share links, PWA.
- Font consistency: bundled Inter, exact metrics, embedded in exports (§21).
- Drag-to-link, and custom link routes with draggable joints (`via` waypoints) (§22).
- Resource label size and side (`labelSize`, `labelSide`); ground labels centred (§23).
- Canvas guides: axes/flow compass and cursor coordinates (§24).
- Rename to Tinyscape (§25), and an identity around the name (§26).
- npm publish via Changesets (§27: set up, first publish pending), landing page with a social card, Tiny Tool Town submission.

---

## 12. Out of scope for v1 (future ideas)

- **Desktop app.** The installable PWA covers "app in its own window" for v1. If a native app is wanted later, wrap `packages/web` in a shell (Tauri or Electron) and add a second `Platform` implementation for native file dialogs, watching the open file for edits made in another editor, local icon folders and `.tinyscape.yaml` file associations. The core, CLI and web code need no changes. This is a self-contained piece a contributor could take on.

- Stacked or elevated objects (`z`) and raised links (needs a more general depth sort)
- Custom 3D shape definitions
- Real-time collaboration
- Import from Terraform state, Kubernetes manifests or CloudFormation (a strong v2 feature: generate the YAML, then auto-layout)
- Animated flows along links
- A VS Code extension with a live preview (the CLI and JSON Schema cover most of this in v1)

## 13. Open questions and risks

- **Vendor icon licensing**: confirm AWS, Azure and GCP redistribution terms before bundling, and confirm Font Awesome's attribution expectations for CC BY icons.
- **Layout quality with pins** (revisited in M4, §18): pinning deliberately never moves unpinned siblings, so a node dragged far away leaves its neighbours where they were. That's the predictable choice; seeding ELK with pinned positions (interactive strategies) is still an option if real diagrams show neighbours looking unrelated to a pinned node.
- **elkjs licence**: EPL-2.0 (or GPL-3.0). Fine as an unmodified dependency of an MIT project. Keep it unmodified and list it in the Credits page and third-party notices.
- **elkjs size**: about 1 MB+, so it must be lazy-loaded. If that's unacceptable, a small custom layered layout is the fallback.
- ~~**Font consistency**~~ resolved in M6 (§21): Inter is bundled, measured exactly and embedded in exports. What's left: scripts other than Latin fall back to system fonts and estimated widths.
- ~~**Naming**~~ resolved (§25): renamed to Tinyscape; the `tinyscape` npm org is claimed.

---

## 14. M0 spike findings (2026-11-27)

The spike code was promoted into `packages/core` in M1 and the `packages/spikes` package removed; see git history for the originals. All three spikes confirmed the approach.

### Spike A: comment-preserving YAML edits ✅

- `yaml` gives every node a `range` of `[start, valueEnd, nodeEnd]`. Editing only the bytes that change preserves comments, key order and flow/block style.
- `setAt` / `removeAt` cover flow maps, block maps, nested block values, `{}` and bare `key:` entries, existing `at` in flow (`[4, 1]`) or block (`- 4` / `- 1`) style, trailing comments, and dangling comments.
- Things to watch:
  - Block collections' ranges end at the start of the *next* line, while scalars and flow collections end before their trailing comment.
  - New keys in a block map are inserted at the map's `valueEnd`, which lands correctly before dangling comments.
- The changes are a CodeMirror `ChangeSpec` as-is. A two-change edit applied as one transaction is undone by a single `undo`, which confirms the single-undo-stack design.

### Spike B: ELK compound layout on the grid ✅ (with a performance caveat)

- `layered` + `INCLUDE_CHILDREN` handles nested groups and edges that cross group borders. ELK coordinates divided by a cell unit and rounded give a clean grid placement.
- Bottom-up resolution (pinned children first, then unpinned children by spiral search, then auto-size the group) satisfied every invariant in a 40-round fuzz test:
  - no sibling overlaps
  - pins honoured exactly
  - children inside group bounds and padding
  - deterministic output
- Pinning a whole group leaves its children's relative positions unchanged, which confirms the relative-`at` design.
- Performance: see §5.3. All the time is in ELK, not in snapping or nudging.
- Visual quality is acceptable for a first pass. A default `groupPadding` of 1 looks cramped with nested groups and labels, so try 2 in M1.

### Spike C: draw order ✅

- The "A is behind B if `A.maxX ≤ B.minX` or `A.maxY ≤ B.minY`" rule, applied to pairs that overlap on screen and topologically sorted, matched a ray-cast ground truth at more than 10,000 random screen points per view rotation (60 random scenes × 4 rotations).
- A naive centre-depth sort fails the same test, which confirms the test can catch real draw-order bugs.
- View rotation is a footprint transform applied before sorting and projecting.

### Tooling notes

- TypeScript 7 (native `tsc`), Vitest 5 and Biome 2.6 work together without workarounds.
- Node ≥ 25 no longer ships corepack. Install pnpm with `npm i -g pnpm` (or use `npx pnpm@10`).
- Biome's `migrate` turned `recommended: true` into `preset: "none"`, which silently disabled linting. It's corrected to `preset: "recommended"`.

---

## 15. M1 notes (2026-11-27)

**Implemented DSL subset.** Everything in §4 except:
- `icons.packs` (M5)
- `notes` (M6)
- `settings.layout.direction` (M4)
- link `via`, `fromSide` and `toSide` (M4)

The schema rejects these as unknown keys rather than silently ignoring them.

**Defaults chosen from looking at real renders:**
- `groupPadding` 2 (1 was cramped, as Spike B suggested)
- `spacing` 3 (2 left no room for links between siblings)

**Group labels go on the front-left edge.** On the back edge, tall resources inside the group hid them.

**Text metrics are still an approximation** (a character-width estimate), so label bounds are deterministic but not exact. The bundled-font metrics table from §5.2 is still needed and is now the main font-consistency task (§13).

**Icons from files and URLs are embedded as `<image>` data URIs**, so they can't be recoloured. Parsing SVG icons into recolourable `<symbol>`s is part of M5. `builtin:` glyphs are real symbols and recolour fine, including in resvg.

**The Node rule is enforced by lint.** Biome's `noNodejsModules` rule applies to `packages/core/src` (excluding tests), so the engine stays browser-safe.

**Node ≥ 23.6 is required** for development, because the CLI runs its TypeScript source directly through Node's type stripping. Publishing (M6) needs a build step, since Node won't strip types inside `node_modules`.

**Test coverage:** 68 tests, including:
- golden SVGs for every example and golden diagnostics for every invalid example
- placement invariants fuzz-tested across random group trees and pins
- draw order checked against a ray-cast ground truth
- the visible-arrowhead routing property, mutation-checked
- CLI tests run as real subprocesses

---

## 16. M2 notes (2026-11-27)

**What shipped.** `packages/web` (Svelte 5 + Vite 8):
- **Editor:** CodeMirror with autocomplete and hover docs driven by the schema (`codemirror-json-schema`), and diagnostics from the engine shown inline and in a clickable problems list.
- **Rendering:** the whole pipeline runs in a Web Worker, debounced, with stale results dropped.
- **Preview:** pan/zoom with fit-to-view and keyboard support. When the current text can't be parsed, the last valid render stays visible.
- **Files and export:** SVG/PNG export, open/save through the File System Access API (with a download fallback), autosave, an examples menu, a resizable split, and a quick-reference panel generated from the engine's catalogue.

**Changes from the plan:**
- Autosave uses `localStorage`, not IndexedDB. Documents are small text, so it's enough. IndexedDB arrives with uploaded icon packs (M5), and autosave can move then.
- Draft-07 JSON Schema (not 2020-12) is the single output format. It's what `codemirror-json-schema` and the VS Code YAML extension handle best.
- `type:` accepts a built-in name or any string, so autocomplete can suggest built-in type names. A test keeps that list in sync with the catalogue.

**Decisions:**
- Preview input follows canvas-tool convention: drag or wheel pans; Ctrl/⌘ + wheel or pinch zooms. M3 will claim left-drag *on a node* for moving it, and dragging the background will keep panning.
- The preview shows the diagram's own theme (`settings.theme`), not the UI's, so what you see is what you export. A dark UI showing a light diagram is intended.
- Editor ligatures are off, so `->` reads as the two characters you type.

**Tooling:**
- `svelte-check` needs TypeScript ≤ 6, so the web package pins TypeScript 6 locally. Everything else uses TypeScript 7.
- Biome lints `.svelte` script blocks without seeing the template, so it reports template-only uses as unused. Its auto-fix would *delete* those imports, so `noUnusedImports` and `noUnusedVariables` are off for `*.svelte` (`svelte-check` covers them).
- E2E tests: 11 Playwright tests against the production build, with a CI job. Locally, `CHROMIUM_PATH=/usr/bin/chromium pnpm e2e` uses the system browser.

**To revisit:**
- The main bundle is about 345 KB gzipped (zod, yaml, CodeMirror and the schema plugin's markdown renderer). ELK (about 1.4 MB) is already split out and only loads in the worker. Options for M6: precompute the JSON Schema at build time so the main thread doesn't need zod, and lazy-load the hover renderer.
- PNG export uses the browser's fonts, so it can differ from the CLI's resvg output. That's the font-consistency risk again (§13).

---

## 17. M3 notes (2026-11-27)

**What shipped:**
- **Drag:** a ghost footprint that snaps to cells and turns green or red, a badge saying what will happen ("Move into …" or "Can't drop here: …"), and the target group highlighted while dragging.
- **Moving between groups:** dropping a node changes its group (moving it into a group, or out to the top level). <kbd>Alt</kbd> while dragging keeps the current group.
- **Selection:** synced both ways. Clicking selects the node's key in the editor; moving the cursor in the editor highlights the node.
- **Other edits:** Unpin, arrow-key nudging (a keyboard alternative to dragging), and a resize handle for groups.
- **Undo:** <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> work from the preview through the editor's history. Every preview edit is a single text change, kept as its own undo step.

**Core API:** `setKey`/`removeKey` (generalised from Spike A); `applyEdit(text, op)` with `move` (optionally changing the parent), `unpin` and `resize`, each returning one minimal change; `layoutInfo()`, the serialisable placement summary with source ranges; and `screenToWorld`, `worldToScreen`, `worldVecToScreen` and `footprintPolygon`.

**Decisions:**
- **Only pinned siblings block a drop.** Auto-placed siblings are re-laid-out around the newly pinned node, which is what pinning is for.
- **Groups drag by their label, or anywhere once selected.** Otherwise a large region group would cover the canvas and dragging could never pan.
- **Drop target** is the innermost group containing the dragged node's centre. A group can never be dropped into itself or its descendants.
- **Resizing** pulls the group's far world corner (x+w, y+d), so `at` never has to change, whichever way the view is rotated.
- **Arrow keys** move in the view frame (→ is +x towards the lower right, ↓ is +y towards the lower left), converted back to world coordinates.

**Bugs found by the browser tests:**
- The drag origin was taken when the pointer crossed the 4 px threshold, which lost the first part of every drag. It's now taken at `pointerdown`.
- Fast consecutive nudges or drags read the layout before the previous edit had re-rendered. Edits are now also applied optimistically to the in-memory layout (`applyOpToLayout`), and the next render replaces it.

**Still open:**
- **Moved to M4:** `pinAll`/freeze (done, §18).
- **Moved to M6 (polish):** a resource palette (drag in new resources), drawing links by dragging between nodes (done, §22), and delete with a dangling-reference check. None is needed for the core "fine-tune the auto-layout" workflow.
- **Links during a drag:** they don't follow the node (they re-route on drop), and the dragged node isn't re-sorted for depth mid-drag. Both are cosmetic.

**Test counts:** 119 unit tests and 19 Playwright tests. The drag suite covers move, moving between groups, an invalid drop, Alt-drag, selection both ways, nudge, unpin, resize, panning, undo/redo, and comment preservation.

---

## 18. M4 notes (2026-11-27)

**Routing (`layout/route.ts`):** A* over (cell, direction) states in the view frame. Lanes run through cell centres, so a route is always half a cell clear of a footprint and adjacent lanes are a full cell apart.
- **Obstacles:** solid footprints. Groups and planes are not obstacles.
- **Costs** (all in `COST`):
  - 1 per cell
  - +2 per bend
  - +2 per cell of floor hidden behind a solid. The test is exact: a floor point is hidden if the line of sight `(x+t, y+t, t)` enters a box.
  - +3 per cell under a group label
  - +3 per cell already used by a link running the same way, +1 where one crosses. Earlier links (document order) get first pick, and later ones spread into neighbouring lanes.
  - Ports cost +0.5 per cell away from the middle of their side, +2 for leaving a solid from a back side, and +3 for reusing another link's port, so links fan out across a side.
- **Visible arrowheads:** an arrowhead into a solid may only use its front ports (`right` = x1, `left` = y1). A start arrow obeys the same rule at the source.
  - Turning on the very last half-cell into a port costs 3. Routes therefore usually approach an arrowhead head-on, but an L into a corner is still allowed when the alternative is a long hook.
- **`via`** is routed leg by leg, carrying the travel direction across each waypoint. A waypoint inside a solid is allowed for that link.
- **`fromSide`/`toSide`** restrict the ports. An arrowhead on a back side of a solid gives `W_HIDDEN_ARROW`.
- **Fallback:** if A* finds no way (e.g. a node walled in), the M1 I/L router is used. It always succeeds.
- **Property tests:** random layouts at every rotation check that segments are axis-aligned, that no route passes through any solid, and that the arrowhead lands on a visible front edge.

**Placement:**
- **`settings.layout.direction`** (`right | down | left | up`) maps directly to ELK's direction. `right` is +x, which is towards the lower right at rotation 0.
- **Compaction:** ELK's layered layout of compound graphs leaves big gaps. Its classic failure is arranging groups diagonally, which left the checkout example's VPC mostly empty. A scanline compaction pass now runs per parent, first along the flow axis and then across it. It keeps ELK's order and `spacing`, moves each node as close to the origin as possible, and never produces overlaps.
  - It runs on every child's ELK slot, including pinned ones. So **pinning or dragging a node never moves its unpinned siblings**, and a test checks this. This is the exit criterion's "doesn't disturb the others unexpectedly".
- Tried and dropped: ELK's `NETWORK_SIMPLEX` node placement made almost no visible difference.

**Labels (`scene/labels.ts`):**
- **Link labels** try the path midpoint first (the M1 behaviour). Next they try the middle, then the quarter points, of each segment, longest first.
  - The first spot clear of solid silhouettes, group labels and other labels wins. Collisions are tested with the separating-axis theorem against each solid's screen hexagon.
- **Group label cells** are shared with the router, so links stay off group labels where they can.

**Freeze:**
- `pinAllOp(layout)` produces a `pinAll` edit op, which applies as one minimal change.
- The web app has a **Pin all** toolbar button (one undo step). It's enabled only when the layout matches the text and there are no errors.
- `tinyscape freeze <file> [--stdout]` rewrites the file in place, and refuses to if the document has errors.
- A test freezes the examples and checks that the SVG is byte-identical and the comments survive.

**Still open:**
- Resource labels (below each solid) don't avoid other solids yet. In the showcase, `ctr`'s label touches `api`.
- Equal-cost routes sometimes take the outside of a cluster rather than the middle. They are the same length, but in isometric they read as a detour.
- `straight` routes ignore obstacles, by design.
- Long layered diagrams come out as a long diagonal strip in isometric. `direction: down` or pins are the workaround, and a wrapping or "grid" layout mode is a possible future option.

**Test counts:** 140 unit tests and 20 Playwright tests. New example: `examples/routing.yaml` (`direction: down`, `via`, `fromSide`/`toSide`).

---

## 19. M5 notes (2026-11-27)

**References:** `icons.packs` maps a name to `builtin:<pack>`, a folder, or a pack.json path/URL. Icons are `name:id`, e.g. `fa:solid/database`. Pack names need at least two characters, because `C:/icons/x.svg` must still read as a path. An undeclared name is `E_UNKNOWN_ICON_PACK`; a pack that can't be opened is one `W_ICON_PACK_NOT_FOUND`, not a warning per icon. Packs open lazily, only when an icon from them is used. The CLI's `--icon-pack name=src` (and `CompileOptions.packs`) overrides or adds to the document's packs.

**SVG icons are rebuilt, not passed through** (`core/resolve/svg-icon.ts`). The preview inserts the SVG with `{@html}`, and packs come from URLs and uploads, so the file is tokenised and only whitelisted shape/paint elements and attributes are written back: no scripts, handlers, foreign content, external `href`/`url()`, entity declarations or editor metadata. `<style>` class/tag rules and `style=""` are inlined as attributes, since Illustrator and Inkscape exports depend on them. Ids are prefixed per symbol so several icons can share a document.
- **Monochrome detection:** an icon that paints with at most one colour (unfilled shapes count as black; gradients and images make it multi-colour) has that colour turned into `currentColor`. pack.json's `monochrome` forces it either way.
- Raster files stay `<image>` data URIs.

**Bundled packs** are generated ES modules (`packages/icons/packs/*.js`, `export default JSON.parse("…")`), committed, and rebuilt by `build:packs` from pinned devDependencies, so they work offline and change only on purpose. Font Awesome Free 7.3.1: 2163 icons as `style/name` (`solid/`, `regular/`, `brands/`), plus 720 older names as aliases so FA 4/5 references still resolve. Search terms are kept for the picker. The data is a dynamic import, so Vite puts it in its own chunk (1.76 MB, about 570 KB gzipped) loaded only when a diagram uses the pack; the main bundle doesn't grow. (A plain `.json` import with `with { type: "json" }` worked in Node and the production build but failed in the Vite dev server, which serves JSON as JavaScript while keeping the attribute.)

**Attribution:** exported SVGs get `<metadata>Icons: …</metadata>` for the packs that actually supplied an icon.

**Goldens** use a fake pack provider, so they don't depend on the real Font Awesome data. `examples/icons.yaml` covers packs, aliases with colour, type icons on several faces and a decal.

**Tooling:** the working copy is checked out with CRLF (`core.autocrlf=true`), and Biome's `pnpm lint` reports every CRLF file. Run `biome check --line-ending=lf <files>` on changed files; git stores LF.

**Kubernetes pack:** the 76 SVGs from kubernetes/community `icons/svg` (Apache-2.0, pinned commit `f9a2228`). `build:packs` fetches that commit with a sparse git checkout (or uses `K8S_ICONS_DIR`), so the raw files aren't committed; the generated module is 356 KB (37 KB gzipped). Ids follow the upstream folders, `resources/unlabeled/pod`, `control-plane/labeled/api`, `infrastructure/unlabeled/node`, with `<category>/<name>` aliases (unlabeled where it exists). Upstream abbreviations get search terms (`deploy` → deployment, `sts` → statefulset, …). The icons are multi-colour, so they're stored as sanitised SVG bodies; the sanitiser now also drops ids that nothing references, which Inkscape exports are full of.

**Vendor icons** (`packages/icons/src/vendor.ts`): AWS, Azure and Google Cloud icons stay unbundled (§8.3). The importer works from file names rather than exact folder layouts, which change between releases. It picks one file per icon (SVG over PNG, size nearest 64 px, size tokens like `_64` or `@5x` stripped), and records folder names as tags.
- **AWS:** `service/ec2`, `resource/ec2-instance`, `group/…`, `category/…`, with the `Amazon-`/`AWS-` prefix dropped.
- **Azure:** `compute/virtual-machine`, without the numeric prefix.
- **GCP:** `bigquery`.
- **Generic:** the folder path.
- Light/dark variants stay separate icons.
- Unit tests use synthetic archives shaped like the downloads. The maintainer checked the result against the real AWS, Azure and Google Cloud downloads (2026-11-28) and the icons looked right.

**Zips:** fflate, platform-neutral. Nested zips are unpacked in place, `__MACOSX` and dotfiles are skipped, and limits (20,000 files, 300 MB) guard against zip bombs.

**CLI:** `tinyscape icons import <aws|azure|gcp|generic|auto> <zip|folder> -o <dir> [--name]` writes `pack.json` plus one file per icon. It refuses a non-empty folder that isn't already a pack. `tinyscape icons list <pack> [--search]` prints ids and tags, id matches first.

**Edit ops:** `setIcon` (sets `icon`, or only its `src` when the icon is written as an object, so `faces` etc. survive) and `addPack`. Both build on a new `setPath`, which creates missing maps in the existing style. `icons:` is inserted before the first diagram section, above any comment lines that introduce it. `scalarText` quotes only where a plain scalar wouldn't read back unchanged (`@alias`, spaces, `true`, numbers…). A pick that also declares its pack is still one text change, so one undo step.

**Web:**
- **Picker** (Icons button): tabs for the bundled packs, packs the document declares, and uploaded packs. It searches ids and tags, with name matches first, and renders 240 tiles at a time.
  - A click sets the icon on the selected resource, else inserts the reference at the cursor (composed with the pack declaration into one CodeMirror transaction).
  - Tiles drag onto resources in the preview, which highlights the drop target.
  - The pack name is the one the document already uses for that source, else `fa` / `k8s` / a slug of the upload's name, made unique.
- **Uploads** ("Add zip…" / "Add folder…") go into IndexedDB as `local:<name>`, in two stores: metadata (read before each compile, so a replaced pack is picked up) and file bytes (read when opened).
  - A `pack.json` or plain folder is kept as is; vendor downloads are detected and converted like `icons import`.
  - `local:` packs only resolve in that browser. Autosave stays in `localStorage`: documents are small, and nothing needed the move.
- **Credits** (Help → Credits): bundled packs, uploaded packs and libraries, with licences.
- **Side panels** (Help, Icons, Credits) share one slot; the open one is remembered.
- **Undo after a pick:** Ctrl+Z in a side panel undoes in the document. Found by driving the app: focus stays on the tile after a click, and nothing handled the key there.
- The panel overlays the right of the preview, as Help does. Resources under it can be reached by panning, or selected from the editor. Fit doesn't account for the open panel yet.

**Tests:** 196 unit tests, plus 4 new Playwright tests (24 in total): pick with pack declaration and one-step undo/redo, insert at the cursor, drag onto a resource reusing a declared pack name, and a vendor-zip upload that renders, survives a reload and appears in Credits.

---

## 20. M6 notes (2026-11-28, in progress)

**Notes overlay** (`scene/notes.ts`):
- `notes: { panel?: right | left | bottom, title?, items: [ "text" | { text, attachTo? } ] }`. `attachTo` takes a group, resource or link id. It's a plain string rather than `Id`, because default link ids look like `web->db`.
- Only attached notes are numbered, in document order, so every number on the panel has a marker on the diagram. Unattached notes get a bullet. An unknown target is `E_UNKNOWN_NOTE_TARGET`, and the note is still listed.
- **Markers** are amber circles (`theme.note`/`noteInk`). On a resource the marker sits just above the top back corner, so it doesn't cover the face icon; on a group, at its back corner; on a link, at the halfway point of the route. Several notes on one target sit side by side.
- Markers carry the target's `data-id`, so clicking one in the preview selects the node.
- **Panel:** placed outside the diagram's bounds (40 px gap), top-aligned for left/right, and below for bottom, where it's as wide as the diagram (up to 640 px of text). Text is word-wrapped with the engine's approximate metrics, and explicit line breaks are kept.
- **Not yet:** markers aren't avoided by links and labels, and the panel's text metrics share the font-consistency caveat (§13).

**Share links** (`web/src/lib/share.ts`):
- The format is `#v1=<base64url(deflate(utf8 yaml))>&name=<file name>`, using fflate's raw deflate at level 9. The starter example's link is shorter than its YAML.
- Opening a link loads the diagram, saves it to autosave straight away, and removes the fragment, so a reload doesn't load it again. If the autosaved work has unsaved changes, the app asks first. A link pasted into the same tab arrives as `hashchange`, which goes through the usual discard check.
- **Share** copies the link (falling back to a prompt if clipboard access is refused). It warns when the link is over 8,000 characters, or when the document uses `local:` packs the recipient won't have.

**PWA:**
- `public/manifest.webmanifest`, plus icons rendered from the favicon by `scripts/app-icons.ts` with resvg: 192 px, 512 px, a 512 px maskable one with the logo inside the safe zone, and an Apple touch icon.
- The service worker is generated at build time by `pwa-plugin.ts`, a ~90-line plugin rather than a dependency. It precaches everything in `dist`, including the compile worker's chunks (ELK and both icon packs), so layout and bundled icons work offline. The cache name is a hash of the file contents.
- Updates install in the background and wait. The status bar offers **Reload**, which saves the document, activates the new worker and reloads. Activating right away (skipWaiting) could have deleted a lazily loaded chunk that a running page still needed.
- Registration happens in production builds only.
- **Found by the offline e2e test:** cached scripts didn't match. Vite's module scripts are requested with an `Origin` header, the server answers `Vary: Origin`, and the precached copies had no `Origin`, so the worker now matches with `ignoreVary`.

**Tests:** 205 unit tests and 27 Playwright tests. The new ones cover a share link opened in a fresh browser (it survives a reload), asking before a link replaces unsaved work, and installability plus working offline: the app shell, ELK layout and Font Awesome icons with the network off.

**Themes** (`scene/theme.ts`):
- `settings.theme` is `light | dark | blueprint | mono`, or `{ extends, …colours }`, where the colours are the `Theme` fields except `edge`. Unset fields fall back to the base theme.
- `saturation` (`mono` uses 0) moves resource, group, link and monochrome-icon colours towards grey. Multi-colour icons and images get an SVG `feColorMatrix` filter instead, which resvg also renders.
- Built-in decals with no colour set (user, internet, cloud) now use the theme's text colour. Before, slate decals were nearly invisible on dark and blueprint.
- Group labels are lightened rather than darkened on dark paper.
- The CLI's `--theme` accepts any built-in theme.
- **Theme picker** (toolbar): the `setTheme` edit op writes `settings.theme`, creating `settings:` above `icons:` and the diagram sections if needed. With a custom theme it changes only `extends`, so the overrides survive. It's one undo step, and the picker follows the text, so undo moves it back.

**Example gallery:**
- The Examples button opens a `<dialog>` with a card per example: a rendered thumbnail, the title (from `title:`), the first comment line as a description, and the file name.
- Thumbnails come from a separate compile worker and are shown as SVG data-URI `<img>`s. Inlined, their `icon-N` symbol ids would clash with the preview's. The worker is released when the dialog closes; thumbnails stay cached.
- The starter comes first. Two new examples: `kubernetes.yaml` (Kubernetes icons, dark) and `serverless.yaml` (Font Awesome, blueprint, a note).
- Example files may be checked out with CRLF, so the metadata parser normalises line endings.

**Docs site** (`packages/docs`, VitePress 1.6):
- **Guides** (hand-written): getting started, layout and pinning, links, icons, themes, notes, the web editor and the CLI. The diagnostics page includes `docs/diagnostics.md`, so that stays the single copy.
- **Generated before every build** by `scripts/generate.ts` (output is gitignored):
  - **DSL reference** from `dslJsonSchema()`: one section per object, with each key's type written the way you'd write it in YAML (`[x, y]`, `` `solid` · `dashed` ``, `map of id → object`). Shapes used in several places are listed once, named by their zod `meta({ title })` (the icon object).
  - **Built-in types** from `CATALOG` and `GLYPHS`, with a rendered picture of every type.
  - **Examples** from `examples/`, and **theme previews** from `guide/theme-sample.yaml` in each built-in theme.
- **Live snippets:** a fenced block marked ` ```yaml diagram ` shows its YAML with the rendered diagram beneath it. Rendering is async and markdown-it isn't, so the generator pre-renders each block to a file named by a hash of its content, and a small markdown-it plugin adds the `<img>`. The build fails on any problem in a docs diagram (examples may show warnings on purpose), and CI runs `pnpm docs:build`, so the docs' YAML can't go stale.
- **Schema descriptions:** every key now has one, with its default, and a core test enforces it. They're also the editor's hover docs. VitePress reads a trailing `{…}` in a table cell as attributes, so code samples in descriptions are in backticks, and the generator escapes braces and angle brackets outside them.
- **Hosting:** one GitHub Pages site, deployed by `.github/workflows/pages.yml` on every push to `main`: the docs at https://colin-geo.github.io/tinyscape/ (`DOCS_BASE`) and the editor at https://colin-geo.github.io/tinyscape/app/ (Vite `base` from `EDITOR_BASE`). The editor went in a subfolder so the docs' URLs stayed put. Its service worker is registered from `app/`, so its scope (and offline cache) covers only the editor. The docs build sets `TINYSCAPE_EDITOR_URL`, so every docs diagram has an "Open in the editor" share link and the nav links to the editor; the editor's Help panel links back to the docs.
- `pnpm docs:dev` / `pnpm docs:build`; `preview` uses port 4174, since the e2e server uses 4173.

**Tests:** 230 unit tests and 28 Playwright tests.

---

## 21. Font consistency (2026-11-30)

**Problem:** labels were sized with a per-character estimate (`0.56 × size` per character), and drawn in whatever `Inter, 'Segoe UI', system-ui…` resolved to. Inter wasn't shipped anywhere, so resvg fell back to a system font, and labels and note text came out wider or narrower than their boxes.

**`packages/fonts`** (`@tinyscape/fonts`): Inter 4 from the pinned `@fontsource/inter` 5.3.0, Latin and Latin Extended subsets, weights 400/500/600/700 (the four the scene uses). `build:fonts` writes:
- `files/*.woff2` for browsers, and `files/*.ttf` for resvg, which can't read WOFF. The TTFs are converted from WOFF1 (inflate the tables, rebuild the sfnt with checksums), and **typographic names (IDs 16/17) are added**. Fontsource's static Medium and SemiBold files have family "Inter Medium"/"Inter SemiBold" and no ID 16. Browsers don't care, because @font-face assigns the family, but resvg takes the family from the file, so without them it drew weights 500/600 with 400/700.
- `files/LICENSE-Inter.txt` (OFL-1.1; Inter has no reserved font name, so adding names is allowed).
- `core/src/text/metrics.ts`: advance widths for every codepoint in both subsets, plus kerning and ligatures. 61 KB, 15 KB gzipped.
- Entry points: `.` (face metadata and credits), `./node` (TTF paths, WOFF2 as base64), `./browser` (`registerFonts()` through the FontFace API, and `embeddableFonts()` by fetching the hashed asset URLs).

**Metrics (`core/src/text/measure.ts`):**
- **Kerning** comes from GPOS `kern` lookups, read by a small parser in the build script (PairPos formats 1 and 2, behind extension lookups). opentype.js's `getKerningValue` missed most of Inter's pairs; with them missing, AVATAR measured 8% wide. Pairs between printable ASCII and Latin-1 are stored as classes (characters with identical rows or columns), the way the font itself does: about 70×75 classes and 900 pairs per weight.
- **Arrow ligatures:** Inter's default `calt` draws `->`, `<->`, `=>`, `-->`, `<==>`, … as one arrow glyph. Each of the 14 sequences that Chromium showed being replaced is measured as its glyph (looked up by name in the font).
- **Whitespace** is collapsed and trimmed, as SVG `<text>` does by default.
- Characters outside the bundled font: 1 em for East Asian wide characters and emoji, 0 for combining marks, 0.6 em otherwise.
- **Checked against Chromium** (`getComputedTextLength`) and resvg: within 0.05% for Latin text at every weight. A unit test pins Chromium-measured widths; a CLI test compares resvg's drawn widths at all four weights (within 0.5%, the limit of ink-bounds measurement); an e2e test compares every label in the live preview with `textWidth`.
- Everything is computed lazily, and the generated table is marked `/* @__PURE__ */`, so the web app's main thread (which never measures text) tree-shakes it out. Only the compile worker carries it.

**Rendering and export:**
- `embedFonts(svg, faces)` (core, pure): reads the SVG's own `<text>` elements and embeds @font-face rules (WOFF2 data URLs) for just the weights and unicode-range subsets in use, after `<title>`/`<metadata>`. A typical Latin diagram uses 2–3 faces: about 25 KB each, 33 KB as base64.
- **CLI:** PNGs load the TTFs first (so they beat any installed Inter of another version), with system fonts only as fallback for other scripts. SVGs embed by default; `--no-embed-font` opts out.
- **Web:** `registerFonts()` at startup, so the preview and the UI draw with the bundled Inter (precached by the service worker like any other asset). Export SVG and Export PNG both embed: a PNG is drawn through an `<img>`, which can't see page fonts.
- **Docs:** every generated diagram embeds its fonts, because they're shown with `<img>`. This took `public/generated` from about 0.3 MB to 2.3 MB (25 diagrams, at most a few per page).
- Golden SVGs don't embed fonts (`compile()` output is unchanged apart from the measurements). The only golden changes were note wrapping in `checkout-platform` and `serverless`, because Inter is a little narrower than the old estimate.

**Not done:** example gallery thumbnails (tiny `<img>`s) aren't embedded and fall back to system fonts. Cyrillic, Greek and Vietnamese subsets aren't bundled; adding them is a `SUBSETS` change, at about 4 × 30 KB of WOFF2 per subset.

---

## 22. Drag-to-link and link joints (2026-11-30)

**Drawing links:** a selected resource or group shows a round arrow handle just off its lower-right edge. Dragging it onto another node adds `from -> to` to `links:`. <kbd>Shift</kbd>+drag from any node does the same without selecting first. While dragging, a dashed line follows the pointer (and snaps to the target's top centre), and the target glows green, or red with the reason in the badge.
- **Targets** are found with `document.elementFromPoint`, so what you drop on is what you see, including tall solids drawn over the floor.
- **Refused:** the node itself, and a link whose shorthand id (`from->to`) already exists, which would be `E_DUPLICATE_LINK_ID`. The reverse direction is a different link and is allowed. A link between a resource and its own group is allowed (it draws as the usual stub).
- **`addLink` op** (`edit/links.ts`): appends `- from -> to` at the indentation of the existing items (block or flow list). If the section is missing, it creates it before `notes:` (and the comments above it), or at the end. The new link is selected straight away.

**Joints = `via` waypoints.** The route's "custom routing" is just `via:` (§18), so the YAML stays the only source of truth and joints work in the CLI too.
- **Selecting a link:** links are 2 px lines, so after each render the preview adds a transparent 12-unit stroke (`.hit`) inside each link's own `<g>`. It stays in the floor layer, under any solid drawn over it, so it never steals clicks from nodes. Selecting a link also selects its list item in the editor, and moving the cursor into a link's item selects the link.
- **Adding a joint:** drag the selected link's line. The new waypoint is the cell under the pointer. It goes into `via` after every existing waypoint that comes earlier along the drawn route (`viaInsertIndex`: arc length of the press point vs. of each waypoint's cell centre).
- **Moving / removing:** drag a joint (it snaps to cells). Double-click it to remove it; the double-click is detected from two clicks within 450 ms, because pointer capture retargets real `dblclick` events. **Reset route** removes them all.
- While dragging a joint, a dashed sketch through the route's ends and the waypoints shows the new order. The real route appears on the next render (within one debounce).
- **`setVia` op:** identifies the link by its index in `links:` (`LinkInfo.index`), because ids can repeat in a broken document. A shorthand link becomes `{ from, to[, arrow], via }` (keeping a trailing comment). Clearing `via` on a one-line object with nothing the shorthand can't say turns it back into `a -> b`, so adding then removing joints round-trips exactly. A block-style `via` list is replaced with a flow one.
- `layoutInfo()` now has `links: LinkInfo[]`: id, index, endpoints, route kind, `via`, the drawn route in **world** coordinates (the router works in the rotated view frame, so points are rotated back), and the item's source range.

**Router change:** `route: straight` used to ignore `via`. It now runs straight through each waypoint's cell centre, so joints work on straight links too. No golden changed (no example combined the two).

**YAML edit refactor:** `setKey`/`removeKey` were split so that their map logic (`setMapKey`, `removeMapKey`) works on any map node, such as a link item. `setMapKey` replaces a block-style collection value from the colon, so it doesn't leave a flow value on the next line. `removeMapKey`, removing the first key of a `- key: …` item, keeps the dash and pulls the next key up onto its line.

**Not done:** deleting a link from the preview (<kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes a mistaken one); dragging a link's end to another node; `fromSide`/`toSide` handles; and links don't follow a node while it's being dragged (§17).

**Tests:** 291 unit tests and 33 Playwright tests. New unit tests cover both ops on block, flow and shorthand links (comments kept), `LinkInfo` under rotation, straight routes through `via`, and the link and joint rules in `drag.ts`. `e2e/links.spec.ts` covers Shift-drag, the handle, refused targets, adding, moving and removing joints, Reset route, and undo.

## 23. Resource label options (2026-12-02)

Resources (and types) take `labelSize` (px) and `labelSide` (`left | right | back-left | back-right`, the same footprint sides as a link's `fromSide`/`toSide`, in the view frame).

- **Ground labels** are centred on the middle of their edge (they used to start at the footprint's corner). Each side gets a ground matrix whose u runs along the edge in reading direction: +x for left/back-right, −y for right/back-left, so text always reads up or down to the right and is never mirrored. v is the glyphs' "down", and the baseline is offset along v so the text keeps a 5 px gap from the edge. Labels sit outside a solid and inside a plane (a plane's default is `back-right`, inside, matching where the old label sat). Behind a solid (back sides), the label moves out by `height` cells. One cell out along −x or −y clears a 1-cell-high top edge on screen, so the label isn't hidden by the solid, which draws above the floor layer.
- **Upright labels** keep the old default, centred below. With a `labelSide` they stand beside the edge's midpoint, pushed 0.35 cells out: the front edges at ground level, the back ones at the top (height h). They're anchored `end` on the left sides and `start` on the right, and still take part in link-label collision avoidance.
- Only the showcase golden changed (its area label is now centred).

## 24. Canvas guides (2026-12-02)

Two editor-only aids for writing positions by hand. They're drawn by the preview, never in the SVG, so exports and goldens are unaffected.

- **Compass** (top-left card): world +x and +y as unit screen vectors, `worldVecToScreen([1, 0] | [0, 1], rotation)`, drawn from a shared origin to frame one floor cell. A thick accent arrow through its middle shows the flow (`settings.layout.direction`: right = +x, down = +y, left = −x, up = −y), and the card names it. `LayoutInfo` now carries `direction` for this.
- **Coordinates**: hovering (mouse or pen, not touch) maps the pointer through the diagram SVG's screen CTM to world coordinates. The readout shows the floored cell, the innermost covering group with the cell relative to it (`at` is parent-relative: `cell − group.abs`), and the resource covering it. The cell is highlighted in the overlay, and a `0, 0` marker shows the origin. The highlight only shows when no gesture is active, so it doesn't fight drag ghosts.
- The pure geometry is in `web/src/lib/guides.ts` (unit tested). The **Axes** and **Coords** toggles by the zoom buttons persist in the UI prefs (`guides`, both on by default). The card has `pointer-events: none`, so it never blocks the canvas.

## 25. Rename to Tinyscape (2026-12-02)

"Isometric Diagrammer" described the tool but wasn't a name: it came in two spellings (`isodiagram` for the CLI, `@isodiagrammer` for the scope), and the "iso-" space is crowded (isoflow, and `isoplan`/`isostack` on npm, both updated in October 2026). Diorama was the first choice, but its npm scope is taken and already holds a `@diorama/cli`. The `tinyscape` npm org is now claimed, and the bare `tinyscape` package name was free when checked.

- Packages are `@tinyscape/*`, the command is `tinyscape`, the schema file is `tinyscape.schema.json`, and the suggested file pattern is `*.tinyscape.yaml`. The docs' editor URL variable is `TINYSCAPE_EDITOR_URL`.
- **Saved browser data survives:** the autosave and UI-prefs keys moved to `tinyscape:*`, falling back to the old `isodiagrammer:*` keys when the new ones are missing. The IndexedDB database for local icon packs keeps its old name (`isodiagrammer`), because renaming it would mean copying every pack.
- **URLs:** the repo becomes `colin-geo/tinyscape`, so the site moves to https://colin-geo.github.io/tinyscape/ (editor at `/tinyscape/app/`). GitHub redirects the repo and git remotes but not Pages, so share links to the old editor URL break unless a small `isodiagrammer` Pages repo redirects them (keeping the `#v1=…` fragment) and replaces the old service worker with one that unregisters itself. Both URLs are on the same origin, so autosaves carry over.

## 26. Identity (2026-12-02)

**Tagline:** "Your infrastructure, in miniature." It's the docs hero text and the README's first line. The plain description ("isometric infrastructure diagrams from YAML") stays in the manifest, the CLI help and metadata.

**Logo** (`web/public/favicon.svg`, copied to `docs/public/`): a sand-coloured base 3 cells square, with a tall clay tower on the left and a short blue block on the right, drawn in the engine's 2:1 isometric projection (top light, left mid, right dark). The blocks stand side by side rather than one in front of the other, so they stay distinct at 16 px. The blue is the default resource colour, which ties the mark to the diagrams; clay is the brand. After changing it, re-run `node packages/web/scripts/app-icons.ts` (tiles are now cream `#fdf4ee`).

**Palette (clay):**

| Token | Hex | Use |
|---|---|---|
| clay-50 | `#fdf4ee` | icon tiles, PWA splash |
| clay-300 | `#f0916b` | logo top; docs links in dark |
| clay-400 | `#e8794f` | editor accent in dark (with dark ink `#1a0f0a`) |
| clay-500 | `#d4603a` | logo left face |
| clay-600 | `#b9472a` | accent in light; solid buttons; `theme-color` |
| clay-700 | `#9c3a21` | hover |

Clay-600 on white is 5.25:1, and white on it the same, so it passes AA for text and buttons. In dark mode the editor uses the lighter clay-400 with dark ink rather than white text, because white on clay-400 is too low-contrast. Diagram themes are unchanged: the brand colour is for the chrome, not the diagrams.

**Where it's applied:** editor accent (selection, handles, drag feedback, toggles) and editor selection colour via `app.css` tokens; docs brand colours, the hero's clay-to-blue name gradient, and a blurred clay/blue glow behind the hero logo (`.vitepress/theme/style.css`); PWA icons and manifest colours; README header.

**Not done:** a CLI help banner. (The social card came with the release work, §27.)

## 27. Release setup (2026-12-03)

**What's published:** `@tinyscape/core`, `@tinyscape/icons`, `@tinyscape/fonts`, and the CLI as the unscoped `tinyscape` (so `npx tinyscape` works; the `@tinyscape` org holds the rest). `web` and `docs` stay private. All four version together (Changesets `fixed`), starting at 0.1.0.

**Build for npm only:** Node won't strip types from files under `node_modules`, so the published packages can't ship `.ts`. Each has a `tsconfig.build.json` (`rewriteRelativeImportExtensions`, `outDir: dist`, tests excluded), and `pnpm build:packages` builds them in dependency order. While building, `paths` maps the sibling packages to their `dist/*.d.ts`, because their workspace `exports` point at `src/*.ts`, which would otherwise be pulled in under the wrong `rootDir`. In the workspace nothing changes: `exports` still point at `src/`, and each package's `publishConfig.exports`/`bin` swap in `dist/` when pnpm packs. `dist/` sits one level below the package like `src/`, so the `../files/` and `../packs/` paths work unchanged.
- The emitted `.d.ts` files keep `./x.ts` specifiers; TypeScript resolves those to the `.d.ts` (checked with a `nodenext` consumer project).
- **Node 22.12+:** the CLI no longer uses `import.meta.main` (Node 24.2+); it compares `realpath(argv[1])` with its own file. Node 22 itself isn't tested locally; the CI `package` job is what checks it.
- pnpm copies the root `LICENSE` into a package that has none, but treated fonts' `files/LICENSE-Inter.txt` as one, so fonts has its own `LICENSE`.
- Core's `VERSION` constant can't read `package.json` (no Node APIs), so `pnpm version-packages` runs `scripts/sync-version.ts` after `changeset version`, and `version.test.ts` fails if they differ.

**Changesets** (v3, `.changeset/config.json`): `pnpm changeset` describes a change. `.github/workflows/release.yml` runs on every push to `main`: with pending changesets it opens or updates a "Release" PR (versions, changelogs, VERSION); otherwise `pnpm release` builds and runs `changeset publish`, which publishes any version not yet on npm, with provenance. So the first release (0.1.0, already in the manifests) needs no changeset. Without an `NPM_TOKEN` secret the job skips publishing with a notice instead of failing. Once the packages exist, npm trusted publishing (OIDC) can replace the token.
- **First publish (2026-12-03):** 0.1.0 of all four went out from `abdbcec`. Two gotchas on the way: `changesets/action@v1` only uses a token passed as `NPM_TOKEN` (otherwise it tries trusted publishing, which can't create new packages: E403), and it finds what was published by parsing stdout, which Changesets v3 no longer matches, so no tags or GitHub releases were made. The workflow now uses **`changesets/action@v2`** (made for CLI v3: renamed inputs, the GitHub token as an input, npm auth from `setup-node`'s `.npmrc` via `NODE_AUTH_TOKEN`, publish detection through the `CHANGESETS_OUTPUT` file). The 0.1.0 tags (`name@version`) and releases were created by hand on `abdbcec`.
- npm also listed a `0.0.0-stage` version on each package at the moment of the first publish, which nothing here requested; `latest` is 0.1.0.

**CI `package` job:** builds and packs the four packages, installs the tarballs into an empty project with npm, and runs `--help`, `validate`, and SVG and PNG renders on Node 22.12 and 24. Locally the same steps passed on Node 24, including lazily loaded icon packs and PNG labels in Inter.

**Docs:** install instructions in the CLI guide, getting started and README; READMEs for each npm page. `generate.ts` also renders `generated/social.png` (1200×630: logo, name, tagline, and an engine-drawn diagram nested inline so resvg uses the bundled Inter for its labels; as an `<image>` the labels were missing). With `TINYSCAPE_SITE_URL` set (the Pages workflow does), the docs carry Open Graph and Twitter card tags pointing at it.
