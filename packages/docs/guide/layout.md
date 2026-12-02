# Layout and pinning

The diagram sits on a grid. Positions (`at`) and sizes (`size`, as `[width, depth]`) are in grid cells, and heights are in cells too.

## Automatic layout

Anything without an `at` is placed automatically. The layout follows the links: things that talk to each other end up next to each other, flowing in one direction. Groups grow to fit what's inside them.

Three settings shape it:

```yaml
settings:
  layout:
    direction: down   # right (default), down, left or up
    spacing: 3        # cells between neighbours (default 3)
    groupPadding: 2   # cells of padding inside groups (default 2)
```

`right` flows towards the lower right of the picture and `down` towards the lower left. Long chains look best flowing `down`.

```yaml diagram
version: 1
settings:
  layout: { direction: down, spacing: 2 }
resources:
  dns: { type: internet, label: DNS }
  lb: { type: loadbalancer }
  api: { type: server, label: API }
  queue: { type: queue, label: Jobs }
  worker: { type: container, label: Worker }
links:
  - dns -> lb
  - lb -> api
  - api -> queue
  - queue -> worker
```

## Pinning

Give a resource or group an `at: [x, y]` and it stays exactly there. Inside a group, `at` is relative to the group's corner, so moving the group moves its contents. Everything you haven't pinned is still laid out around what you have.

```yaml diagram
version: 1
groups:
  app: { label: App tier, at: [0, 0], size: [10, 6] }
resources:
  web: { type: server, in: app, at: [1, 2] }
  api: { type: server, in: app, at: [6, 2] }
  db: { type: database }
links:
  - web -> api
  - api -> db
```

A group with a fixed `size` keeps it; if its contents don't fit you get `E_GROUP_TOO_SMALL`. Without `size` a group fits its children.

In the [web editor](/guide/editor), dragging something in the preview writes its `at` for you, and **Pin all** pins everything at once. From the command line, `isodiagram freeze` does the same: it writes every computed position into the file, keeping your comments, so the layout can't shift when the diagram changes later.

## Sizes, heights and shapes

Every resource gets its footprint, height and shape from its type, and you can override them:

```yaml diagram
version: 1
resources:
  rack: { type: server, size: [3, 2], height: 2.5, label: Big server }
  bucket: { type: storage, shape: box, color: "#84cc16" }
  floor: { type: area, size: [4, 3], label: Loading bay }
```

Shapes are `box`, `cylinder`, `plane` (a flat tile on the ground) and `decal` (an icon standing on the ground, with no solid; `user`, `internet` and `cloud` are decals).

## Labels

A resource's label stands upright, centred below it. `labelPlane: ground` lays it flat on the floor instead, centred along one edge. `labelSide` picks the edge: `left` or `right` (the two front sides you can see), or `back-left` or `back-right`. A plane's label sits just inside its edge (`back-right` unless you choose another). An upright label with a `labelSide` stands beside that edge. `labelSize` sets the font size in px (13 for upright labels, 12 on the ground). A type can set all three for every resource of that type.

```yaml diagram
version: 1
resources:
  web: { at: [0, 0], labelSide: right, label: Web tier }
  api: { at: [5, 0], labelPlane: ground, labelSide: right, labelSize: 16 }
  db: { type: database, at: [0, 4], labelPlane: ground }
  bay: { type: area, at: [5, 4], size: [4, 3], labelSize: 16, label: Loading bay }
```

## Your own types

Define a type once under `types:` and use it like a built-in one. A type with a built-in name changes that built-in type for this diagram.

```yaml diagram
version: 1
types:
  gpu: { shape: box, size: [2, 2], height: 2, color: "#a855f7" }
  database: { color: "#0ea5e9" }
resources:
  train: { type: gpu, label: Training }
  infer: { type: gpu, label: Inference }
  features: { type: database, label: Features }
links:
  - features -> train
  - train -> infer
```

## View and canvas

```yaml
settings:
  view: { rotation: 90 }        # turn the whole diagram: 0, 90, 180 or 270
  grid: { style: simple }       # none, simple or technical (default)
  canvas: { padding: 3 }        # margin around the diagram, in cells
```

By default the canvas fits the diagram. `canvas: { at: [0, 0], size: [30, 20] }` fixes it instead, which keeps the picture the same size as a diagram grows.
