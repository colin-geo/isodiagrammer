import { describe, expect, test } from "vitest";
import { diagramBlocks, diagramFile, diagramPlugin } from "./diagrams.ts";

const page = [
  "# Page",
  "```yaml diagram",
  "version: 1",
  "```",
  "```yaml",
  "not: rendered",
  "```",
  "````yaml diagram",
  "version: 1",
  "resources: { a: {} }",
  "````",
].join("\r\n");

describe("yaml diagram blocks", () => {
  test("are found by their info string", () => {
    expect(diagramBlocks(page)).toEqual(["version: 1\n", "version: 1\nresources: { a: {} }\n"]);
  });

  test("are named by content, ignoring line endings and trailing space", () => {
    expect(diagramFile("version: 1\r\n")).toBe(diagramFile("version: 1\n\n"));
    expect(diagramFile("version: 1\n")).not.toBe(diagramFile("version: 2\n"));
    expect(diagramFile("version: 1\n")).toMatch(/^generated\/diagrams\/[0-9a-f]{12}\.svg$/);
  });

  test("render as code plus the picture, and an editor link when configured", () => {
    const fallback = (tokens: { info: string; content: string }[], i: number) =>
      `<pre data-lang="${tokens[i]?.info}">${tokens[i]?.content}</pre>`;
    const md: { renderer: { rules: { fence?: typeof fallback } } } = {
      renderer: { rules: { fence: fallback } },
    };
    diagramPlugin("https://editor.example/")(md);
    const render = (info: string) =>
      md.renderer.rules.fence?.([{ info, content: "version: 1\n" }], 0) ?? "";
    expect(render("yaml")).toBe('<pre data-lang="yaml">version: 1\n</pre>');
    const out = render("yaml diagram");
    expect(out).toContain('<pre data-lang="yaml">');
    expect(out).toContain(`<img src="/${diagramFile("version: 1\n")}"`);
    expect(out).toMatch(/href="https:\/\/editor\.example\/#v1=[\w-]+"/);
  });
});
