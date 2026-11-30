# Icons

Most built-in types already carry a simple glyph. To use a different icon, set `icon` on a resource or type.

## Icon packs

Declare a pack once under `icons.packs`, giving it a name of at least two characters, then refer to its icons as `name:id`:

```yaml diagram
version: 1
icons:
  packs:
    fa: builtin:fontawesome-free
    k8s: builtin:kubernetes
resources:
  api: { type: server, icon: fa:solid/code }
  orders: { type: database, icon: fa:solid/cart-shopping }
  pod: { type: container, icon: k8s:resources/pod }
links:
  - api -> orders
  - api -> pod
```

Two packs are bundled and work offline:

| Pack | Source | Ids | Licence |
|---|---|---|---|
| Font Awesome Free 7 | `builtin:fontawesome-free` | `solid/…`, `regular/…`, `brands/…` (Font Awesome 5 names such as `solid/ambulance` still resolve) | CC BY 4.0 |
| Kubernetes community icons | `builtin:kubernetes` | `resources/pod`, `control-plane/api`, `infrastructure/node`… | Apache-2.0 |

A pack can also be:

- **a folder** of SVG or PNG files, such as `./icons/acme`: an icon's id is its path without the extension (`acme:aws/ec2`). Relative paths are relative to the diagram file.
- **a `pack.json`**, as a path or URL, describing the icons and their licence:

```json
{
  "name": "acme",
  "version": "1.0.0",
  "license": "MIT",
  "attribution": "Icons by Acme",
  "homepage": "https://example.com/icons",
  "icons": {
    "aws/ec2": { "file": "aws/ec2.svg", "tags": ["compute", "vm"] }
  }
}
```

Exported SVGs credit the packs they use in their `<metadata>`.

To find an id, use the web editor's **Icons** picker (it searches names and tags, and declares the pack for you), or `isodiagram icons list builtin:fontawesome-free --search cart`.

## Other icon references

| Reference | Example |
|---|---|
| A pack icon | `fa:solid/database` |
| A built-in glyph | `builtin:lock` (see [the list](/reference/types#built-in-glyphs)) |
| An alias | `@brand` (see below) |
| A file, relative to the diagram | `./logo.svg` |
| A URL | `https://example.com/logo.svg` |
| A data URI | `data:image/svg+xml;base64,…` |

## Placement and colour

Write the icon as an object to choose where it goes and how it looks:

```yaml diagram
version: 1
icons:
  packs:
    fa: builtin:fontawesome-free
resources:
  top: { type: server, icon: fa:solid/shield-halved, label: top (default) }
  sides: { type: server, icon: { src: fa:solid/shield-halved, faces: [left, right], size: 0.5 }, label: sides }
  red: { type: server, icon: { src: fa:solid/shield-halved, faces: all, color: "#dc2626" }, label: all faces }
```

- `faces`: `top`, `left`, `right`, or `all`; one or a list.
- `size`: the fraction of the face the icon fills (default 0.6; 1 for decals).
- `color`: single-colour icons are drawn in this colour (by default, one that contrasts with the face). Multi-colour icons keep their own colours.
- `opacity`: 0–1.

## Aliases

Give an icon a name under `icons.aliases` and use it as `@name`, so the details live in one place:

```yaml
icons:
  packs:
    fa: builtin:fontawesome-free
  aliases:
    brand: { src: fa:solid/rocket, color: "#7c3aed" }
resources:
  site: { type: server, icon: "@brand" }
```

Quote it: YAML doesn't allow a plain value to start with `@`.

## AWS, Azure and Google Cloud icons

Vendor icons can be used in diagrams but not redistributed, so they aren't bundled. Download them from the vendor:

- AWS: <https://aws.amazon.com/architecture/icons/>
- Azure: <https://learn.microsoft.com/azure/architecture/icons/>
- Google Cloud: <https://cloud.google.com/icons>

Then either add the zip in the web editor's icon picker (**Add zip…**; it stays in your browser and is used as `local:<name>`), or convert it into a pack folder with the CLI:

```sh
isodiagram icons import auto ./Asset-Package.zip -o ./icons/aws
```

and declare it: `aws: ./icons/aws`. Ids follow the vendor's names, for example `aws:service/ec2`, `azure:compute/virtual-machine` or `gcp:bigquery`.
