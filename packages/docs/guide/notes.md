# Notes

Notes are numbered explanations in a panel beside the diagram. A note with `attachTo` puts a matching numbered marker on a group, resource or link:

```yaml diagram
version: 1
resources:
  web: { type: server }
  db: { type: database }
links:
  - web -> db
notes:
  title: How it works
  items:
    - { attachTo: db, text: "Nightly backups, kept for 30 days." }
    - { attachTo: web->db, text: Connections go through a pool of 20. }
    - Deployed to two regions.
```

- `items`: each is a string, or `{ text, attachTo }`. A link's id is `from->to` unless it sets its own `id`.
- `panel`: `right` (default), `left` or `bottom`.
- `title`: the panel heading (default "Notes"; `""` for none).

Long notes wrap. A YAML block scalar keeps your line breaks:

```yaml
notes:
  items:
    - attachTo: db
      text: |
        Primary in eu-west-1.
        Read replica in eu-central-1.
```

An `attachTo` that names nothing is an error (`E_UNKNOWN_NOTE_TARGET`); the note is still listed, without a marker.
