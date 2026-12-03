<img src="https://raw.githubusercontent.com/colin-geo/tinyscape/main/packages/web/public/favicon.svg" alt="" width="64" height="64">

# tinyscape

**Your infrastructure, in miniature.** Describe your system in a few lines of YAML and get a clean isometric diagram, laid out and routed for you, as SVG or PNG.

```sh
npm install -g tinyscape     # Node 22.12 or later
tinyscape render arch.yaml -o arch.svg
```

```yaml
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
links:
  - users -> lb
  - lb -> web
  - { from: web, to: db, label: SQL, style: dashed }
```

![The Tinyscape web editor: YAML on the left, the isometric diagram it describes on the right](https://raw.githubusercontent.com/colin-geo/tinyscape/main/docs/images/editor.png)

## Commands

```sh
tinyscape render arch.yaml -o arch.svg            # or .png (--scale 2), --theme dark|blueprint|mono, --watch
tinyscape validate arch.yaml                      # exit 1 on errors; --format json for CI
tinyscape freeze arch.yaml                        # write every computed position back as at:
tinyscape icons import auto ./Asset-Package.zip -o ./icons/aws   # your AWS/Azure/GCP download → icon pack
tinyscape schema > tinyscape.schema.json          # JSON Schema for editor autocomplete
```

The same engine runs the [web editor](https://colin-geo.github.io/tinyscape/app/) (live preview, drag-and-drop that writes back to your YAML), so CLI output matches the preview byte for byte.

- [Documentation](https://colin-geo.github.io/tinyscape/): guides, the DSL reference, examples
- [Source and issues](https://github.com/colin-geo/tinyscape)

MIT licensed. Bundles Font Awesome Free and Kubernetes icons and the Inter font; their licences are listed in the docs.
