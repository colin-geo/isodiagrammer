import { describe, expect, test } from "vitest";
import { compile } from "../compile.ts";
import { saturate } from "../resolve/color.ts";
import { imageIcon } from "../resolve/icons.ts";
import { resolveTheme, THEME_NAMES, THEMES } from "./theme.ts";

/** data: URIs become images, like the real providers do */
const icons = { load: async (src: string) => imageIcon(src) };
const render = (text: string) => compile(text, { icons });

const doc = (theme: string) => `version: 1
settings: { theme: ${theme} }
groups:
  vpc: { label: VPC, style: zone }
resources:
  web: { type: server, in: vpc }
  people: { type: user }
  pod: { icon: "data:image/png;base64,AA==" }
links:
  - people -> web
`;

describe("themes", () => {
  test.each(THEME_NAMES)("%s renders with its background", async (name) => {
    const r = await render(doc(name));
    expect(r.diagnostics).toEqual([]);
    expect(r.svg).toContain(`fill="${THEMES[name].background}"`);
  });

  test("a custom theme extends a built-in one, overriding only what it sets", async () => {
    const r = await render(doc('{ extends: dark, background: "#101820", link: "#7dd3fc" }'));
    expect(r.diagnostics).toEqual([]);
    expect(r.svg).toContain('fill="#101820"');
    expect(r.svg).toContain('stroke="#7dd3fc"');
    expect(r.svg).toContain(`fill="${THEMES.dark.paper}"`); // inherited
    expect(resolveTheme({ extends: "mono", text: undefined }).text).toBe(THEMES.mono.text);
  });

  test("unknown theme names and keys are schema errors", async () => {
    expect((await render(doc("neon"))).diagnostics[0]?.code).toBe("E_SCHEMA");
    expect((await render(doc("{ colour: red }"))).diagnostics[0]?.code).toBe("E_UNKNOWN_KEY");
  });

  test("mono greys resources, groups and icons; multi-colour icons get a filter", async () => {
    const svg = (await render(doc("mono"))).svg ?? "";
    expect(svg).not.toContain('fill="#3b82f6"'); // server blue
    expect(svg).toContain(`fill="${saturate("#3b82f6", 0)}"`);
    expect(svg).toContain('<filter id="desaturate"><feColorMatrix type="saturate" values="0"/>');
    expect(svg).toMatch(/<symbol id="icon-\d+"[^>]*><g filter="url\(#desaturate\)"><image /);
    // monochrome glyphs are recoloured instead, not filtered
    expect(svg).not.toMatch(/<g filter="url\(#desaturate\)"><path/);
    expect((await render(doc("light"))).svg).not.toContain("desaturate");
  });

  test("built-in decals with no colour set follow the theme's text colour", async () => {
    for (const name of ["light", "blueprint"] as const) {
      const svg = (await render(doc(name))).svg ?? "";
      const people = svg.slice(svg.indexOf('data-id="people"'));
      expect(people.slice(0, people.indexOf("</g>"))).toContain(`color="${THEMES[name].text}"`);
    }
    const own = await render(
      doc("blueprint").replace("{ type: user }", '{ type: user, color: "#ff0000" }'),
    );
    expect(own.svg).toContain('color="#ff0000"');
  });
});

test("saturate", () => {
  expect(saturate("#ff0000", 1)).toBe("#ff0000");
  expect(saturate("#ff0000", 0)).toBe("#4c4c4c");
  expect(saturate("teal", 0)).toBe("teal"); // non-hex colours pass through
});
