# @tinyscape/core

The engine behind [Tinyscape](https://colin-geo.github.io/tinyscape/): YAML in, isometric infrastructure diagram (SVG) out. It parses and validates the DSL (with exact source ranges for every diagnostic), lays out and routes the diagram, renders a self-contained SVG, and makes minimal, comment-preserving edits to the YAML. It has no DOM or Node dependencies, so it runs the same in Node, browsers and workers.

```ts
import { compile } from "@tinyscape/core";

const result = await compile(yamlText);
```

Most people want the [`tinyscape`](https://www.npmjs.com/package/tinyscape) CLI or the [web editor](https://colin-geo.github.io/tinyscape/app/). MIT licensed.
