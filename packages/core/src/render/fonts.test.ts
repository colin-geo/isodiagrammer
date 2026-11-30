import { describe, expect, test } from "vitest";
import {
  embedFonts,
  type FontFaceData,
  facesFor,
  parseUnicodeRange,
  textByWeight,
} from "./fonts.ts";

const face = (weight: number, unicodeRange: string, woff2 = `w${weight}`): FontFaceData => ({
  family: "Inter",
  weight,
  unicodeRange,
  woff2,
});
const LATIN = "U+0000-00FF,U+2000-206F";
const EXT = "U+0100-02BA";
const FACES = [face(400, LATIN), face(400, EXT, "x400"), face(600, LATIN), face(600, EXT, "x600")];

const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><title>T</title><metadata>Icons: x</metadata>${body}</svg>`;

describe("font embedding", () => {
  test("parses unicode-range, including wildcards", () => {
    expect(parseUnicodeRange("U+0000-00FF, U+0131,U+4??")).toEqual([
      [0, 255],
      [0x131, 0x131],
      [0x400, 0x4ff],
    ]);
  });

  test("collects the characters drawn at each weight, unescaping entities", () => {
    const used = textByWeight(
      svg('<text x="0" font-size="12">a&amp;</text><text font-weight="600">-&gt;</text>'),
    );
    expect([...(used.get(400) ?? [])]).toEqual([97, 38]);
    expect([...(used.get(600) ?? [])]).toEqual([45, 62]);
  });

  test("embeds only the weights and ranges in use", () => {
    const s = svg('<text>abc</text><text font-weight="600">Łódź</text>');
    expect(facesFor(s, FACES).map((f) => f.woff2)).toEqual(["w400", "w600", "x600"]);
  });

  test("a weight that isn't bundled uses the nearest", () => {
    expect(facesFor(svg('<text font-weight="700">a</text>'), FACES).map((f) => f.woff2)).toEqual([
      "w600",
    ]);
  });

  test("the style goes after the title and metadata", () => {
    const out = embedFonts(svg("<text>a</text>"), FACES);
    expect(out).toContain(
      '<metadata>Icons: x</metadata><style>@font-face{font-family:"Inter";font-style:normal;font-weight:400;unicode-range:U+0000-00FF,U+2000-206F;src:url(data:font/woff2;base64,w400) format("woff2")}</style><text>',
    );
  });

  test("no text, no change", () => {
    const s = svg('<path d="M0 0"/>');
    expect(embedFonts(s, FACES)).toBe(s);
    expect(embedFonts(svg("<text>a</text>"), [])).toBe(svg("<text>a</text>"));
  });
});
