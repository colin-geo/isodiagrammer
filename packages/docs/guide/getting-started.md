# Getting started

Tinyscape turns a YAML description of your infrastructure into an isometric diagram. You write what exists and what talks to what; the engine places everything, routes the links around the boxes and draws it. When the automatic layout isn't quite what you want, you pin things where they should go.

It comes in two parts that share one engine, so a diagram looks the same in both:

- **[The web editor](https://colin-geo.github.io/tinyscape/app/)**: YAML on the left, a live preview on the right, with autocomplete, drag-and-drop, icon picker and export. Nothing is uploaded; your work stays in the browser.
- **The CLI** (`tinyscape`): renders, validates and pins diagrams from the command line, for docs builds and CI. Install it with `npm install -g tinyscape`, or run `npx tinyscape`; see [The CLI](./cli).

## Your first diagram

Every document starts with `version: 1`. Then list your **resources**, each keyed by an id, and the **links** between them:

```yaml diagram
version: 1
resources:
  web: { type: server }
  db: { type: database }
links:
  - web -> db
```

`type` picks how a resource looks. There are [built-in types](/reference/types) for the usual things (server, database, queue, cache, load balancer, users…), and you can define your own.

## Groups

Groups are areas on the ground, such as a cloud region, a VPC or a subnet. A resource goes in a group with `in:`, and groups can be nested the same way:

```yaml diagram
version: 1
groups:
  vpc: { label: VPC, style: zone }
  private: { in: vpc, label: Private subnet }
resources:
  users: { type: user, label: Customers }
  web: { type: server, in: vpc }
  db: { type: database, in: private }
  cache: { type: cache, in: private }
links:
  - users -> web
  - web -> db
  - web -> cache
```

## Next steps

- [Layout and pinning](/guide/layout): how automatic layout works and how to take control.
- [Links](/guide/links): arrows, styles, labels and routing.
- [Icons](/guide/icons), [Themes](/guide/themes) and [Notes](/guide/notes).
- [The web editor](/guide/editor) and [the CLI](/guide/cli).
- The [DSL reference](/reference/dsl) lists every key.
