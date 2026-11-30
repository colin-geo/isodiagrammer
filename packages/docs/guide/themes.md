# Themes

`settings.theme` sets the colours of everything that isn't a resource: background, grid, text, links and note markers. In the web editor, the theme picker in the toolbar writes it for you.

```yaml
settings:
  theme: blueprint
```

<div class="theme-grid">
  <figure><img src="/generated/themes/light.svg" alt="The light theme"><figcaption><code>light</code> (default)</figcaption></figure>
  <figure><img src="/generated/themes/dark.svg" alt="The dark theme"><figcaption><code>dark</code></figcaption></figure>
  <figure><img src="/generated/themes/blueprint.svg" alt="The blueprint theme"><figcaption><code>blueprint</code></figcaption></figure>
  <figure><img src="/generated/themes/mono.svg" alt="The mono theme"><figcaption><code>mono</code>: greyscale, for print</figcaption></figure>
</div>

`mono` also turns resources, groups, links and icons grey, including multi-colour icons.

The CLI's `--theme` overrides the document's theme, so one diagram can be rendered several ways:

```sh
isodiagram render arch.yaml -o arch-dark.png --theme dark
```

## Custom themes

Start from a built-in theme and change some colours:

```yaml diagram
version: 1
settings:
  theme:
    extends: dark
    background: "#101820"
    paper: "#14232e"
    link: "#7dd3fc"
    text: "#f1f5f9"
resources:
  web: { type: server }
  db: { type: database }
links:
  - { from: web, to: db, label: SQL }
```

Without `extends`, a custom theme starts from `light`. `saturation` (0–1) tones down the colours of resources, groups, links and icons; 0 is greyscale. The [reference](/reference/dsl#settings-theme) lists every colour.
