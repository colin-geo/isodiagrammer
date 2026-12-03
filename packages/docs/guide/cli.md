# The CLI

`tinyscape` renders and checks diagrams from the command line, for docs builds and CI. It uses the same engine as the web editor, so the output matches the preview.

## Install

Node 22.12 or later:

```sh
npm install -g tinyscape     # or per project: npm install -D tinyscape
npx tinyscape --help         # or run it without installing
```

## render

```sh
tinyscape render arch.yaml -o arch.svg
tinyscape render arch.yaml -o arch.png --scale 2
tinyscape render arch.yaml -o arch.svg --watch
```

The output format comes from the extension, `.svg` or `.png`.

Labels are drawn in [Inter](https://rsms.me/inter/), which comes with the tool, and the engine sizes everything with Inter's exact metrics. PNGs always use the bundled copy, whatever fonts are installed. SVGs embed the weights and character ranges they use, usually 25–75 KB, so they look the same in any viewer. With `--no-embed-font` the file is smaller, but viewers without Inter installed draw labels in another font that may not fit.

| Option | |
|---|---|
| `-o, --output <path>` | The output file |
| `--scale <n>` | PNG scale factor (default 2) |
| `--theme <name>` | Override `settings.theme`: `light`, `dark`, `blueprint` or `mono` |
| `--no-embed-font` | SVG: don't embed the label font |
| `-w, --watch` | Render again whenever the file changes |
| `--icon-pack <name=src>` | Add or override an icon pack; repeatable. `src` is a folder, a `pack.json` path or URL, or `builtin:fontawesome-free` / `builtin:kubernetes` |

## validate

```sh
tinyscape validate arch.yaml other.yaml
tinyscape validate arch.yaml --format json
```

Prints problems as `file:line:col: severity CODE: message`, or as JSON for tools. See [Diagnostics](/reference/diagnostics) for the codes.

## freeze

```sh
tinyscape freeze arch.yaml
tinyscape freeze arch.yaml --stdout
```

Writes every automatically placed position into the file as `at:`, keeping comments and formatting, so the layout stays put from then on. `--stdout` prints the result instead.

## icons

```sh
tinyscape icons import auto ./Asset-Package.zip -o ./icons/aws
tinyscape icons list builtin:kubernetes --search pod
```

`icons import <aws|azure|gcp|generic|auto> <zip|folder> -o <dir> [--name <name>]` turns a vendor icon download into a pack folder; see [Icons](/guide/icons#aws-azure-and-google-cloud-icons). `icons list <pack> [--search <text>]` lists a pack's icon ids and tags.

## schema

```sh
tinyscape schema > tinyscape.schema.json
```

Prints the DSL's JSON Schema. With the VS Code YAML extension, add this to `settings.json` for autocomplete and checking in VS Code:

```json
"yaml.schemas": { "./tinyscape.schema.json": "*.tinyscape.yaml" }
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | OK (warnings don't count) |
| 1 | The diagram has errors |
| 2 | Bad arguments, or a file couldn't be read or written |
