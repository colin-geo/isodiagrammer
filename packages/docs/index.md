---
layout: home

hero:
  name: Tinyscape
  text: Your infrastructure, in miniature
  tagline: Describe your system in a few lines of YAML and get a clean isometric diagram, laid out and routed for you. Fine-tune it by dragging, and export SVG or PNG.
  image:
    src: /favicon.svg
    alt: A small isometric base with a clay tower and a blue block
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: DSL reference
      link: /reference/dsl
    - theme: alt
      text: Examples
      link: /examples

features:
  - title: Text first
    details: The YAML is the diagram. It diffs, reviews and versions like code, and the CLI renders it in CI.
  - title: Automatic layout and routing
    details: Resources are placed for you and links route around boxes. Pin anything with at, steer links with via.
  - title: A live editor
    details: Live preview, autocomplete, and drag-and-drop that writes back to your YAML, keeping your comments.
  - title: Icons and themes
    details: Font Awesome and Kubernetes icons built in, your own packs and vendor downloads, and light, dark, blueprint and mono themes.
---

```yaml diagram
version: 1
title: Checkout platform
groups:
  vpc: { label: VPC, style: zone }
  public: { in: vpc, label: Public subnet }
  private: { in: vpc, label: Private subnet }
resources:
  users: { type: user, label: Customers }
  lb: { type: loadbalancer, in: public }
  web: { type: server, in: public }
  db: { type: database, in: private }
  cache: { type: cache, in: private }
links:
  - users -> lb
  - lb -> web
  - { from: web, to: db, label: SQL, style: dashed }
  - web -> cache
```
