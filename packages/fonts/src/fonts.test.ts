import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fontMetricsSource } from "@isodiagrammer/core";
import { describe, expect, test } from "vitest";
import { buildSfnt, withTypographicNames, woffTables } from "../scripts/build-fonts.ts";
import { FACES } from "./index.ts";
import { embeddableFonts, ttfFiles } from "./node.ts";

const pkg = JSON.parse(readFileSync(join(import.meta.dirname, "../package.json"), "utf8"));

describe("bundled font", () => {
  test("every face has its WOFF2 and TTF, plus the licence", () => {
    expect(FACES.map((f) => f.weight)).toEqual([400, 400, 500, 500, 600, 600, 700, 700]);
    for (const f of ttfFiles()) expect(existsSync(f), f).toBe(true);
    for (const f of FACES)
      expect(existsSync(join(import.meta.dirname, "../files", `${f.file}.woff2`))).toBe(true);
    expect(existsSync(join(import.meta.dirname, "../files/LICENSE-Inter.txt"))).toBe(true);
  });

  test("the engine's metrics come from the pinned font version", () => {
    expect(fontMetricsSource()).toBe(
      `@fontsource/inter ${pkg.devDependencies["@fontsource/inter"]}`,
    );
  });

  test("embeddable data is the WOFF2 files", async () => {
    const fonts = await embeddableFonts();
    expect(fonts).toHaveLength(FACES.length);
    expect(
      Buffer.from(fonts[0]?.woff2 ?? "", "base64")
        .subarray(0, 4)
        .toString(),
    ).toBe("wOF2");
  });

  test("the TTFs are found as family Inter at their weight (typographic names)", () => {
    for (const [i, f] of FACES.entries()) {
      const ttf = readFileSync(ttfFiles()[i] as string);
      const names = nameStrings(ttf);
      expect(names.get(16)).toBe("Inter");
      expect(names.get(17)).toBe(
        { 400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold" }[f.weight],
      );
    }
  });
});

describe("sfnt helpers", () => {
  test("WOFF → TTF keeps every table and writes valid checksums", () => {
    const woff = readFileSync(
      join(
        import.meta.dirname,
        "../node_modules/@fontsource/inter/files/inter-latin-400-normal.woff",
      ),
    );
    const { flavor, tables } = woffTables(woff);
    const ttf = buildSfnt(flavor, tables);
    const v = new DataView(ttf.buffer);
    expect(v.getUint16(4)).toBe(tables.length);
    // The whole file sums to the magic number once head's adjustment is in place.
    let sum = 0;
    for (let i = 0; i < ttf.length; i += 4) sum = (sum + v.getUint32(i)) >>> 0;
    expect(sum).toBe(0xb1b0afba);
  });

  test("typographic names replace any existing ones", () => {
    const woff = readFileSync(
      join(
        import.meta.dirname,
        "../node_modules/@fontsource/inter/files/inter-latin-500-normal.woff",
      ),
    );
    const name = woffTables(woff).tables.find((t) => t.tag === "name")?.data as Uint8Array;
    const twice = withTypographicNames(withTypographicNames(name, "A", "B"), "Inter", "Medium");
    const strings = nameTable(twice);
    expect(strings.get(1)).toBe("Inter Medium");
    expect(strings.get(16)).toBe("Inter");
    expect(strings.get(17)).toBe("Medium");
  });
});

/** Windows-platform names in a name table, by id. */
function nameTable(name: Uint8Array): Map<number, string> {
  const v = new DataView(name.buffer, name.byteOffset, name.byteLength);
  const out = new Map<number, string>();
  for (let i = 0; i < v.getUint16(2); i++) {
    const r = 6 + i * 12;
    if (v.getUint16(r) !== 3) continue;
    const start = v.getUint16(4) + v.getUint16(r + 10);
    let s = "";
    for (let j = 0; j < v.getUint16(r + 8); j += 2)
      s += String.fromCharCode(v.getUint16(start + j));
    out.set(v.getUint16(r + 6), s);
  }
  return out;
}

function nameStrings(ttf: Uint8Array): Map<number, string> {
  const v = new DataView(ttf.buffer, ttf.byteOffset, ttf.byteLength);
  for (let i = 0; i < v.getUint16(4); i++) {
    const r = 12 + i * 16;
    if (String.fromCharCode(...ttf.subarray(r, r + 4)) === "name")
      return nameTable(ttf.subarray(v.getUint32(r + 8), v.getUint32(r + 8) + v.getUint32(r + 12)));
  }
  throw new Error("no name table");
}
