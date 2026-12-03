<img src="packages/web/public/favicon.svg" alt="" width="72" height="72">

# Tinyscape

**Your infrastructure, in miniature.** Turn a YAML description of your infrastructure into a Cloudcraft-style **isometric diagram**, with automatic layout, fine-tuning with `at:` coordinates, and SVG/PNG export. Comes as a web editor (live preview, drag-and-drop that writes back to your YAML, autocomplete, export) and a CLI for docs and CI pipelines.

[![The Tinyscape web editor: the YAML below on the left, and the isometric diagram it describes on the right](docs/images/editor.png)](https://colin-geo.github.io/tinyscape/app/)

> **Status:** milestones M0–M5 done (engine, CLI, web editor with drag-and-drop, obstacle-avoiding link routing, icon packs); M6 (polish and publish) is close to done. See [PLAN.md](PLAN.md) for the design and roadmap.

```yaml
version: 1
title: Checkout platform

groups:
  vpc:     { label: VPC, style: zone }
  public:  { in: vpc, label: Public subnet }
  private: { in: vpc, label: Private subnet }

resources:
  users: { type: user, label: Customers }
  lb:    { type: loadbalancer, in: public }
  web:   { type: server, in: public }
  db:    { type: database, in: private, at: [4, 2] }   # pinned; the rest is auto-laid-out

links:
  - users -> lb
  - lb -> web
  - { from: web, to: db, label: SQL, style: dashed }
  - { from: web, to: users, toSide: right, via: [[2, 9]] }   # steer a route by hand
```

Links route around boxes automatically and keep their arrowheads on sides you can see. Steer them with `via:` waypoints and `fromSide`/`toSide` (`left`, `right`, `back-left`, `back-right`, as seen on screen). Set the overall flow with `settings: { layout: { direction: down } }`.

**Icons** come from packs. Declare a pack once and use `name:id` wherever an icon goes:

```yaml
icons:
  packs:
    fa: builtin:fontawesome-free   # bundled: Font Awesome Free (CC BY 4.0)
    k8s: builtin:kubernetes        # bundled: Kubernetes community icons (Apache-2.0)
    acme: ./icons/acme             # a folder of SVG/PNG files (id = path without extension)
    corp: https://example.com/icons/pack.json
resources:
  db: { type: database, icon: fa:solid/database }
  pod: { type: container, icon: k8s:resources/pod }
  vm: { icon: { src: acme:aws/ec2, faces: [top, left] } }
```

Single-colour SVG icons are recoloured with the resource colour or `icon.color`; multi-colour icons keep their colours. Exported SVGs credit the packs they use in `<metadata>`. A pack can also be a `pack.json` with `{ name, version, license, attribution, homepage, icons: { id: { file, tags?, monochrome? } } }`.

AWS, Azure and Google Cloud icons can be used in diagrams but not redistributed, so they aren't bundled: download them from the vendor and convert the zip with `tinyscape icons import`, or add it in the web editor's icon picker.

More in [`examples/`](examples/), and in the [docs](https://colin-geo.github.io/tinyscape/).

## Web editor

Try it at **https://colin-geo.github.io/tinyscape/app/**, or run it locally:

```bash
pnpm install
pnpm dev          # http://localhost:5173
```

YAML on the left, live preview on the right. **Drag** things in the preview to fine-tune the automatic layout: the editor updates with an `at:` (and `in:` when you drop into another group), keeping your comments. Drag from one item to another (with the selected item's link handle, or <kbd>Shift</kbd>+drag) to add a link, and drag a selected link's line to add joints (`via:` waypoints) that reroute it. Click to select (synced with the editor), use the arrow keys to nudge, **Unpin** to hand a node back to auto-layout, **Pin all** to freeze the whole layout into `at:` values, and <kbd>Ctrl</kbd>+<kbd>Z</kbd> to undo from either side. Schema autocomplete (<kbd>Ctrl</kbd>+<kbd>Space</kbd>) and hover docs work in the editor; problems are underlined and listed below it. Drag or scroll to pan the preview, and use <kbd>Ctrl</kbd>+wheel to zoom. Your work autosaves in the browser; **Open**/**Save** read and write `.yaml` files, and **Export** produces SVG or PNG.

**Examples** opens a gallery of the example diagrams. The theme picker switches between `light`, `dark`, `blueprint` and `mono` (greyscale, for print), and writes `settings.theme` into the YAML. A custom theme extends a built-in one: `theme: { extends: dark, background: "#101820", link: "#7dd3fc" }`.

**Share** copies a link that opens the diagram: the YAML is compressed into the part of the URL after `#`, which browsers never send to a server, so nothing is uploaded. The editor is also an installable app (your browser's Install option) that keeps working offline once it has been opened.

**Icons** opens a searchable icon picker. Click an icon to set it on the selected resource (or insert it at the cursor), or drag it onto a resource in the preview; the pack is declared under `icons.packs` for you, in the same undo step. **Add zip…** / **Add folder…** store your own packs in the browser (used as `local:<name>`), including vendor downloads, which are converted automatically. Licences for the bundled packs and libraries are under Help → Credits.

## CLI

Node 22.12 or later: `npm install -g tinyscape`, or `npx tinyscape …` without installing.

```bash
tinyscape render arch.yaml -o arch.svg
tinyscape render arch.yaml -o arch.png --scale 2 --theme blueprint   # light | dark | blueprint | mono
tinyscape render arch.yaml -o arch.svg --watch
tinyscape render arch.yaml -o arch.svg --no-embed-font   # smaller SVG; labels need Inter installed
tinyscape validate arch.yaml                # exit 1 on errors; --format json for CI
tinyscape freeze arch.yaml                  # write every computed position as at: (--stdout to preview)
tinyscape render arch.yaml -o arch.svg --icon-pack acme=./icons   # add or override a pack
tinyscape icons import auto ./Asset-Package.zip -o ./icons/aws     # your AWS/Azure/GCP download → pack
tinyscape icons list builtin:kubernetes --search pod               # find icon ids
tinyscape schema > tinyscape.schema.json   # editor autocomplete
```

Until the package is published, run it from a checkout with `node packages/cli/src/main.ts …` (Node ≥ 23.6 runs the TypeScript directly).

**Editor autocomplete:** with the VS Code YAML extension, add to `settings.json`:

```json
"yaml.schemas": { "./tinyscape.schema.json": "*.tinyscape.yaml" }
```

Labels are drawn in [Inter](https://rsms.me/inter/) (SIL OFL), which ships with the tool. Layout uses its exact metrics, PNGs are rendered with the bundled copy, and SVG exports embed the weights they use, so labels fit their boxes everywhere.

Problems are reported with stable codes. See [docs/diagnostics.md](docs/diagnostics.md).

## Docs

The [docs site](https://colin-geo.github.io/tinyscape/) (`packages/docs`, VitePress) has guides, a DSL reference generated from the schema, the built-in types and the examples. Every diagram in it is rendered by the engine at build time.

```bash
pnpm docs:dev     # http://localhost:5174
pnpm docs:build   # fails if any diagram in the docs has a problem
```

## Development

Requires Node ≥ 23.6 and [pnpm](https://pnpm.io) (`npm i -g pnpm`).

```bash
pnpm install
pnpm test        # watch mode
pnpm test:run    # single run (CI); add -u to accept intentional golden changes
pnpm lint        # Biome lint + format check
pnpm format      # apply Biome fixes
pnpm typecheck
pnpm dev         # web editor dev server
pnpm e2e         # Playwright end-to-end tests (CHROMIUM_PATH=/usr/bin/chromium to use a system browser)
```

| Path | What |
|---|---|
| `packages/core` | Framework-free engine: parse → resolve → layout → scene → SVG, plus YAML edit operations |
| `packages/core/src/__golden__` | Committed SVG/diagnostic snapshots of every example: review changes in diffs |
| `packages/icons` | Icon pack format and loaders, plus the bundled packs (`pnpm --filter @tinyscape/icons build:packs` regenerates them from the pinned upstream packages) |
| `packages/fonts` | The label font (Inter): WOFF2 for browsers, TTF for resvg. `pnpm --filter @tinyscape/fonts build:fonts` regenerates them, and the engine's metrics table (`core/src/text/metrics.ts`), from the pinned `@fontsource/inter` |
| `packages/cli` | The `tinyscape` command |
| `packages/web` | The web editor (Svelte 5 + Vite) |
| `packages/docs` | The docs site (VitePress); the DSL reference, types and examples pages are generated by `scripts/generate.ts` |
| `examples/` | Example diagrams (also the golden-test fixtures) |

## License

MIT
