import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import { compile } from "../compile.ts";
import { applyEdit, type EditOp } from "./ops.ts";
import { applyChanges } from "./yaml-edit.ts";

const run = (text: string, op: EditOp) => {
  const changes = applyEdit(text, op);
  expect(changes.length).toBeLessThanOrEqual(1);
  return applyChanges(text, changes);
};
const links = (text: string) => (parse(text) as { links?: unknown[] }).links;

const BASE = `version: 1
resources:
  web: {}
  api: {}
  db: { type: database }
`;

describe("addLink", () => {
  test("appends to a block list, keeping comments", () => {
    const text = `${BASE}links:
  - web -> api   # traffic
  # the database
  - api -> db
`;
    const out = run(text, { kind: "addLink", from: "web", to: "db" });
    expect(links(out)).toEqual(["web -> api", "api -> db", "web -> db"]);
    expect(out).toContain("# traffic\n  # the database\n  - api -> db\n  - web -> db\n");
  });

  test("appends to a block list of objects", () => {
    const text = `${BASE}links:
    - from: web
      to: api
`;
    const out = run(text, { kind: "addLink", from: "api", to: "db" });
    expect(links(out)).toEqual([{ from: "web", to: "api" }, "api -> db"]);
    expect(out.endsWith("      to: api\n    - api -> db\n")).toBe(true);
  });

  test("appends to a flow list", () => {
    expect(
      links(run(`${BASE}links: [web -> api]\n`, { kind: "addLink", from: "api", to: "db" })),
    ).toEqual(["web -> api", "api -> db"]);
    expect(links(run(`${BASE}links: []\n`, { kind: "addLink", from: "api", to: "db" }))).toEqual([
      "api -> db",
    ]);
  });

  test("fills in an empty links:", () => {
    const out = run(`${BASE}links:\n`, { kind: "addLink", from: "web", to: "api" });
    expect(links(out)).toEqual(["web -> api"]);
  });

  test("creates the section at the end, or before notes", () => {
    const out = run(BASE, { kind: "addLink", from: "web", to: "api" });
    expect(out).toBe(`${BASE}\nlinks:\n  - web -> api\n`);

    const withNotes = `${BASE}\n# Explanations\nnotes:\n  items:\n    - { on: db, text: Hi }\n`;
    const out2 = run(withNotes, { kind: "addLink", from: "web", to: "api" });
    expect(out2).toContain("links:\n  - web -> api\n\n# Explanations\nnotes:");
    expect(links(out2)).toEqual(["web -> api"]);
  });

  test("the new link renders", async () => {
    const out = run(BASE, { kind: "addLink", from: "web", to: "db" });
    const r = await compile(out);
    expect(r.diagnostics).toEqual([]);
    expect(r.routes?.map((x) => x.link.id)).toEqual(["web->db"]);
  });
});

describe("setVia", () => {
  test.each([
    ["web -> api", { from: "web", to: "api", via: [[3, 4]] }],
    ["web <-> api", { from: "web", to: "api", arrow: "both", via: [[3, 4]] }],
    ["web -- api", { from: "web", to: "api", arrow: "none", via: [[3, 4]] }],
  ])("turns the shorthand %s into an object", (shorthand, expected) => {
    const text = `${BASE}links:\n  - ${shorthand}   # keep me\n`;
    const out = run(text, { kind: "setVia", link: 0, via: [[3, 4]] });
    expect(links(out)).toEqual([expected]);
    expect(out).toContain("# keep me");
  });

  test.each(["web -> api", "web <-> api", "web -- api"])(
    "removing the joints turns %s back into the shorthand",
    (shorthand) => {
      const text = `${BASE}links:\n  - ${shorthand}   # keep me\n`;
      const added = run(text, { kind: "setVia", link: 0, via: [[3, 4]] });
      expect(run(added, { kind: "setVia", link: 0, via: [] })).toBe(text);
    },
  );

  test("clearing a shorthand link's via changes nothing", () => {
    expect(
      applyEdit(`${BASE}links:\n  - web -> api\n`, { kind: "setVia", link: 0, via: [] }),
    ).toEqual([]);
  });

  test("flow objects: add, replace, remove", () => {
    const text = `${BASE}links:\n  - { from: web, to: api, label: x }\n`;
    const added = run(text, {
      kind: "setVia",
      link: 0,
      via: [
        [1, 2],
        [3, 2],
      ],
    });
    expect(added).toContain("- { from: web, to: api, label: x, via: [[1, 2], [3, 2]] }");
    const replaced = run(added, { kind: "setVia", link: 0, via: [[5, 5]] });
    expect(replaced).toContain("- { from: web, to: api, label: x, via: [[5, 5]] }");
    expect(run(replaced, { kind: "setVia", link: 0, via: [] })).toBe(text);
  });

  test("block objects: add, replace, remove", () => {
    const text = `${BASE}links:
  - from: web   # source
    to: api
  - api -> db
`;
    const added = run(text, { kind: "setVia", link: 0, via: [[1, 2]] });
    expect(added).toContain("    to: api\n    via: [[1, 2]]\n  - api -> db");
    const replaced = run(added, { kind: "setVia", link: 0, via: [[7, 8]] });
    expect(links(replaced)?.[0]).toEqual({ from: "web", to: "api", via: [[7, 8]] });
    expect(run(replaced, { kind: "setVia", link: 0, via: [] })).toBe(text);
  });

  test("replaces a block-style via list", () => {
    const text = `${BASE}links:
  - from: web
    via:
      - [1, 1]
      - [2, 2]
    to: api
`;
    const out = run(text, { kind: "setVia", link: 0, via: [[9, 9]] });
    expect(out).toContain("    via: [[9, 9]]\n    to: api\n");
    expect(links(out)?.[0]).toEqual({ from: "web", via: [[9, 9]], to: "api" });
  });

  test("removing via when it's the first key of a block item keeps the item valid", () => {
    const text = `${BASE}links:
  - via: [[1, 1]]
    from: web
    to: api
`;
    const out = run(text, { kind: "setVia", link: 0, via: [] });
    expect(out).toContain("links:\n  - from: web\n    to: api\n");
    expect(links(out)).toEqual([{ from: "web", to: "api" }]);
  });

  test("routes through the new waypoint", async () => {
    const text = `${BASE}links:\n  - web -> db\n`;
    const out = run(text, { kind: "setVia", link: 0, via: [[0, 8]] });
    const r = await compile(out);
    expect(r.diagnostics).toEqual([]);
    const pts = r.routes?.[0]?.points ?? [];
    const passes = pts.some((p, i) => {
      const q = pts[i + 1];
      if (!q) return false;
      const [x, y] = [0.5, 8.5];
      const onX = p[0] === x && q[0] === x && (y - p[1]) * (y - q[1]) <= 0;
      const onY = p[1] === y && q[1] === y && (x - p[0]) * (x - q[0]) <= 0;
      return onX || onY;
    });
    expect(passes).toBe(true);
  });

  test("throws for a missing link", () => {
    expect(() => applyEdit(BASE, { kind: "setVia", link: 0, via: [[1, 1]] })).toThrow(/no links/);
    expect(() =>
      applyEdit(`${BASE}links: [web -> api]\n`, { kind: "setVia", link: 3, via: [[1, 1]] }),
    ).toThrow(/links\[3\]/);
  });
});
