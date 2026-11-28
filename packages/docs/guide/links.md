# Links

`links` is a list. The short form is a string:

| Shorthand | Meaning |
|---|---|
| `a -> b` | arrow from `a` to `b` |
| `a <-> b` | arrows both ways |
| `a -- b` | a line with no arrows |

A link can join resources or groups. For anything more, write it as an object:

```yaml diagram
version: 1
resources:
  web: { type: server }
  db: { type: database }
  cache: { type: cache }
  logs: { type: storage }
links:
  - { from: web, to: db, label: SQL }
  - { from: web, to: cache, style: dashed, color: "#ef4444" }
  - { from: web, to: logs, style: dotted, arrow: none }
```

- `style`: `solid` (default), `dashed` or `dotted`.
- `arrow`: `end` (default), `start`, `both` or `none`.
- `label`: text along the link.
- `color`: any CSS colour; by default links take the theme's link colour.

Each link has an id, `from->to` (for example `web->db`), used by [notes](/guide/notes) and in problem messages. If you link the same pair twice, give one of them an explicit `id`.

## Routing

Links run along the grid and route around boxes automatically, keeping their arrowheads on sides you can see. `route: straight` draws a direct line instead, ignoring anything in the way.

When the automatic route isn't the one you want, steer it:

- **`fromSide` / `toSide`**: the side the link leaves from or arrives on: `left` or `right` (the two front sides you can see), `back-left` or `back-right` (the hidden ones). An arrowhead on a back side is hidden by the solid, so that is a warning (`W_HIDDEN_ARROW`).
- **`via`**: grid cells `[x, y]` the route must pass through, in order. These are absolute, not relative to any group.

```yaml diagram
version: 1
resources:
  db: { type: database, label: Postgres, at: [0, 0] }
  backup: { type: storage, label: Backups, at: [8, 4] }
links:
  - { from: db, to: backup, fromSide: right, toSide: left, via: [[3, 7]], style: dashed, label: nightly }
```

The grid's coordinates are easiest to read with `settings: { grid: { style: technical } }`, the default, which marks every fifth line.
