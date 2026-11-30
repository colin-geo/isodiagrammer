import { dslJsonSchema } from "@isodiagrammer/core";
import { describe, expect, test } from "vitest";
import { anchorFor, type JsonSchema, referenceMarkdown, referenceSections } from "./reference.ts";

const schema = dslJsonSchema() as JsonSchema;

describe("DSL reference", () => {
  test("has a section per object, with shared shapes listed once", () => {
    const paths = referenceSections(schema).map((s) => s.path);
    expect(paths).toEqual(
      expect.arrayContaining(["", "settings.layout", "resources.<id>", "links[]", "notes.items[]"]),
    );
    expect(paths.filter((p) => p === "icon object")).toHaveLength(1);
    expect(new Set(paths).size).toBe(paths.length);
  });

  test("keys from every level appear", () => {
    const rows = referenceSections(schema).flatMap((s) => s.rows.map((r) => `${s.path}:${r.key}`));
    for (const key of [
      "resources.<id>:at",
      "links[]:fromSide",
      "settings.theme:saturation",
      ":version",
    ])
      expect(rows).toContain(key);
  });

  test("types read as YAML, not JSON Schema", () => {
    const md = referenceMarkdown(schema);
    expect(md).toContain("| `version` **required** | `1` |");
    expect(md).toContain("| `rotation` | `0` · `90` · `180` · `270` |");
    expect(md).toContain("| `spacing` | integer ≥ 0 |"); // no 9007199254740991
    expect(md).toContain("| `at` | [x, y] |");
    expect(md).toContain("map of id → [object](#resources-id) or empty");
    expect(md).toContain("[object](#icon-object)");
  });

  test("descriptions can't break the page", () => {
    const md = referenceMarkdown({
      type: "object",
      properties: { a: { type: "string", description: "x <b> or { y } but `<c> { d }` | e" } },
    });
    expect(md).toContain("| `a` | string | x &lt;b&gt; or &#123; y &#125; but `<c> { d }` \\| e |");
  });

  test("anchors", () => {
    expect(anchorFor("")).toBe("top-level");
    expect(anchorFor("resources.<id>")).toBe("resources-id");
    expect(anchorFor("notes.items[]")).toBe("notes-items-item");
  });
});
