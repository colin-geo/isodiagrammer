import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import { applyEdit, diffChange, type EditOp } from "./ops.ts";
import { applyChanges } from "./yaml-edit.ts";

const DOC = `version: 1
# Layout tweaks below were made by dragging.
groups:
  vpc: { label: VPC }          # flow group
  db-tier:
    in: vpc                    # nested
    label: Data
resources:
  web: { type: server, in: vpc }   # web tier
  db:
    type: database   # managed
    in: db-tier
    at: [1, 1]       # pinned on purpose
  users: { type: user }
`;

type Entry = Record<string, unknown>;
type Doc = { groups: Record<string, Entry>; resources: Record<string, Entry> };

const run = (op: EditOp) => applyChanges(DOC, applyEdit(DOC, op));
const comments = (t: string) =>
  t.split("\n").flatMap((l) => (l.includes("#") ? [l.slice(l.indexOf("#"))] : []));

describe("applyEdit", () => {
  test.each<[string, EditOp, (d: Doc) => void]>([
    [
      "move within parent (adds at)",
      { kind: "move", id: "web", at: [3, 4] },
      (d) => expect(d.resources.web).toMatchObject({ in: "vpc", at: [3, 4] }),
    ],
    [
      "move updates existing at in place",
      { kind: "move", id: "db", at: [5, 2] },
      (d) => expect(d.resources.db?.at).toEqual([5, 2]),
    ],
    [
      "reparent into a group",
      { kind: "move", id: "users", at: [2, 2], parent: "vpc" },
      (d) => expect(d.resources.users).toEqual({ type: "user", in: "vpc", at: [2, 2] }),
    ],
    [
      "reparent changes existing in",
      { kind: "move", id: "db", at: [0, 3], parent: "vpc" },
      (d) => expect(d.resources.db).toMatchObject({ in: "vpc", at: [0, 3] }),
    ],
    [
      "move to top level removes in",
      { kind: "move", id: "db", at: [-4, 0], parent: null },
      (d) => {
        expect(d.resources.db?.in).toBeUndefined();
        expect(d.resources.db?.at).toEqual([-4, 0]);
      },
    ],
    [
      "move a group",
      { kind: "move", id: "db-tier", at: [6, 1] },
      (d) => expect(d.groups["db-tier"]).toMatchObject({ in: "vpc", at: [6, 1] }),
    ],
    ["unpin", { kind: "unpin", id: "db" }, (d) => expect(d.resources.db?.at).toBeUndefined()],
    [
      "resize a flow group",
      { kind: "resize", id: "vpc", size: [12, 8] },
      (d) => expect(d.groups.vpc?.size).toEqual([12, 8]),
    ],
    [
      "resize a block group",
      { kind: "resize", id: "db-tier", size: [5, 5] },
      (d) => expect(d.groups["db-tier"]?.size).toEqual([5, 5]),
    ],
  ])("%s, as one change, keeping every comment", (_name, op, check) => {
    const changes = applyEdit(DOC, op);
    expect(changes).toHaveLength(1);
    const out = applyChanges(DOC, changes);
    check(parse(out) as Doc);
    const expected = comments(DOC).filter(
      (c) => !(op.kind === "unpin" && c.includes("pinned on purpose")),
    );
    expect(comments(out)).toEqual(expected);
  });

  test("a no-op edit produces no change", () => {
    expect(applyEdit(DOC, { kind: "move", id: "db", at: [1, 1] })).toEqual([]);
    expect(applyEdit(DOC, { kind: "unpin", id: "users" })).toEqual([]);
  });

  test("unknown ids throw", () => {
    expect(() => applyEdit(DOC, { kind: "unpin", id: "ghost" })).toThrow(/ghost/);
  });

  test("reparenting a flow entry writes in before at", () => {
    expect(run({ kind: "move", id: "users", at: [2, 2], parent: "vpc" })).toContain(
      "users: { type: user, in: vpc, at: [2, 2] }",
    );
  });
});

describe("diffChange", () => {
  test("minimal single change", () => {
    expect(diffChange("abcdef", "abXYef")).toEqual({ from: 2, to: 4, insert: "XY" });
    expect(diffChange("same", "same")).toBeUndefined();
    expect(diffChange("aa", "aaa")).toEqual({ from: 2, to: 2, insert: "a" });
  });
});

describe("icon edits", () => {
  const apply = (text: string, op: EditOp) => applyChanges(text, applyEdit(text, op));

  test("setIcon with a pack declares icons.packs before the diagram sections, in one change", () => {
    const op: EditOp = {
      kind: "setIcon",
      id: "web",
      src: "fa:solid/server",
      pack: { name: "fa", src: "builtin:fontawesome-free" },
    };
    expect(applyEdit(DOC, op)).toHaveLength(1);
    const out = apply(DOC, op);
    expect(out).toBe(`version: 1
icons:
  packs:
    fa: builtin:fontawesome-free

# Layout tweaks below were made by dragging.
groups:
  vpc: { label: VPC }          # flow group
  db-tier:
    in: vpc                    # nested
    label: Data
resources:
  web: { type: server, in: vpc, icon: fa:solid/server }   # web tier
  db:
    type: database   # managed
    in: db-tier
    at: [1, 1]       # pinned on purpose
  users: { type: user }
`);
    // A second icon from the same pack doesn't declare it again.
    const again = apply(out, { ...op, id: "users", src: "fa:solid/user" });
    expect(again.match(/fontawesome-free/g)).toHaveLength(1);
    expect((parse(again) as Doc).resources.users?.icon).toBe("fa:solid/user");
  });

  test("setIcon replaces an existing icon, or just its src when written as an object", () => {
    const doc = `version: 1
resources:
  a: { icon: builtin:server }
  b:
    icon: { src: "@db", faces: [left] }   # keep faces
`;
    const out = apply(apply(doc, { kind: "setIcon", id: "a", src: "@lock" }), {
      kind: "setIcon",
      id: "b",
      src: "k8s:resources/pod",
    });
    expect(out).toBe(`version: 1
resources:
  a: { icon: "@lock" }
  b:
    icon: { src: k8s:resources/pod, faces: [left] }   # keep faces
`);
  });

  test("addPack fills existing icons/packs maps in either style, and skips declared names", () => {
    expect(
      apply("version: 1\nicons:\n  aliases: { db: x }\n", {
        kind: "addPack",
        name: "k8s",
        src: "builtin:kubernetes",
      }),
    ).toBe("version: 1\nicons:\n  aliases: { db: x }\n  packs:\n    k8s: builtin:kubernetes\n");
    expect(
      apply("version: 1\nicons: { packs: { fa: builtin:fontawesome-free } }\n", {
        kind: "addPack",
        name: "mine",
        src: "local:My icons",
      }),
    ).toBe(
      'version: 1\nicons: { packs: { fa: builtin:fontawesome-free, mine: "local:My icons" } }\n',
    );
    expect(
      apply("version: 1\nicons:\n", {
        kind: "addPack",
        name: "fa",
        src: "builtin:fontawesome-free",
      }),
    ).toBe("version: 1\nicons: { packs: { fa: builtin:fontawesome-free } }\n");
    const declared = "version: 1\nicons: { packs: { fa: ./other } }\n";
    expect(applyEdit(declared, { kind: "addPack", name: "fa", src: "builtin:x" })).toEqual([]);
    expect(apply("version: 1\n", { kind: "addPack", name: "fa", src: "builtin:x" })).toBe(
      "version: 1\nicons:\n  packs:\n    fa: builtin:x\n",
    );
  });
});

describe("setTheme", () => {
  const apply = (text: string, op: EditOp) => applyChanges(text, applyEdit(text, op));
  const op: EditOp = { kind: "setTheme", name: "blueprint" };

  test("adds settings above icons and the diagram sections when there are none", () => {
    expect(
      apply("version: 1\ntitle: T\nicons:\n  aliases: { a: b }\nresources:\n  a: {}\n", op),
    ).toBe(
      "version: 1\ntitle: T\nsettings:\n  theme: blueprint\n\nicons:\n  aliases: { a: b }\nresources:\n  a: {}\n",
    );
  });

  test("replaces a theme name, in flow or block settings", () => {
    expect(apply("version: 1\nsettings: { theme: dark, grid: { style: simple } }\n", op)).toBe(
      "version: 1\nsettings: { theme: blueprint, grid: { style: simple } }\n",
    );
    expect(apply("version: 1\nsettings:\n  grid: { style: simple }   # keep\n", op)).toBe(
      "version: 1\nsettings:\n  grid: { style: simple }   # keep\n  theme: blueprint\n",
    );
  });

  test("a custom theme keeps its colours: only extends changes", () => {
    expect(apply('version: 1\nsettings:\n  theme: { extends: dark, link: "#fff" }\n', op)).toBe(
      'version: 1\nsettings:\n  theme: { extends: blueprint, link: "#fff" }\n',
    );
    expect(apply('version: 1\nsettings:\n  theme: { link: "#fff" }\n', op)).toBe(
      'version: 1\nsettings:\n  theme: { link: "#fff", extends: blueprint }\n',
    );
  });
});
