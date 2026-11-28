import { describe, expect, test } from "vitest";
import { describeExample, EXAMPLES, STARTER } from "./examples.ts";

describe("examples", () => {
  test("title and description come from the document", () => {
    const ex = describeExample(
      "a.yaml",
      '# First line.\n# Second line.\nversion: 1\ntitle: "My diagram"\n',
    );
    expect(ex).toMatchObject({ title: "My diagram", description: "First line." });
    expect(describeExample("c.yaml", "# CRLF line\r\ntitle: T\r\n")).toMatchObject({
      title: "T",
      description: "CRLF line",
    });
    expect(describeExample("b.yaml", "version: 1\n")).toMatchObject({
      title: "b.yaml",
      description: "",
    });
  });

  test("every bundled example has a title and description; the starter comes first", () => {
    expect(EXAMPLES[0]).toBe(STARTER);
    expect(STARTER?.name).toBe("checkout-platform.yaml");
    for (const ex of EXAMPLES) {
      expect(ex.title, ex.name).not.toBe(ex.name);
      expect(ex.description.length, ex.name).toBeGreaterThan(10);
    }
  });
});
