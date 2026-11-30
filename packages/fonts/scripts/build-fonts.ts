/**
 * Regenerates the bundled label font from the pinned @fontsource/inter devDependency, so the
 * files change only when this script is re-run after an upgrade:
 *
 *   pnpm --filter @isodiagrammer/fonts build:fonts
 *
 * Writes:
 * - files/inter-<subset>-<weight>.woff2  for browsers (the web app, and @font-face in exports)
 * - files/inter-<subset>-<weight>.ttf    for resvg, which can't read WOFF (converted from WOFF1,
 *                                        with typographic names added; see interTtf)
 * - files/LICENSE-Inter.txt             the SIL Open Font License, which must travel with them
 * - src/faces.ts                         which face covers which weight and unicode-range
 * - ../core/src/text/metrics.ts          advance widths and kerning, so the engine measures
 *                                        labels exactly as browsers and resvg draw them
 */
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import opentype from "opentype.js";

const VERSION = "5.3.0";
const SUBSETS = ["latin", "latin-ext"] as const;
const WEIGHTS = [400, 500, 600, 700] as const;

const root = join(import.meta.dirname, "..");
const src = join(root, "node_modules/@fontsource/inter");
const files = join(root, "files");
const coreText = join(root, "../core/src/text");

const pkg = JSON.parse(readFileSync(join(src, "package.json"), "utf8"));
if (pkg.version !== VERSION) throw new Error(`@fontsource/inter is ${pkg.version}, not ${VERSION}`);

interface SfntTable {
  tag: string;
  data: Uint8Array;
}

/** WOFF 1.0 → its sfnt flavour and tables (inflated). */
export function woffTables(woff: Uint8Array): { flavor: number; tables: SfntTable[] } {
  const v = new DataView(woff.buffer, woff.byteOffset, woff.byteLength);
  if (v.getUint32(0) !== 0x774f4646) throw new Error("not a WOFF 1.0 file");
  const tables = Array.from({ length: v.getUint16(12) }, (_, i) => {
    const e = 44 + i * 20;
    const offset = v.getUint32(e + 4);
    const compLength = v.getUint32(e + 8);
    const origLength = v.getUint32(e + 12);
    const raw = woff.subarray(offset, offset + compLength);
    const data = compLength < origLength ? new Uint8Array(inflateSync(raw)) : raw;
    if (data.length !== origLength) throw new Error("bad WOFF table length");
    return { tag: String.fromCharCode(...woff.subarray(e, e + 4)), data };
  });
  return { flavor: v.getUint32(4), tables };
}

const pad4 = (n: number) => (n + 3) & ~3;

function checksum(bytes: Uint8Array): number {
  const padded = new Uint8Array(pad4(bytes.length));
  padded.set(bytes);
  const v = new DataView(padded.buffer);
  let sum = 0;
  for (let i = 0; i < padded.length; i += 4) sum = (sum + v.getUint32(i)) >>> 0;
  return sum;
}

/** Tables → a plain sfnt (TrueType/OpenType) file, with checksums and head's adjustment. */
export function buildSfnt(flavor: number, input: readonly SfntTable[]): Uint8Array {
  const tables = [...input].sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
  const numTables = tables.length;
  const headerSize = 12 + 16 * numTables;
  const out = new Uint8Array(tables.reduce((s, t) => s + pad4(t.data.length), headerSize));
  const o = new DataView(out.buffer);
  const entrySelector = Math.floor(Math.log2(numTables));
  const searchRange = 2 ** entrySelector * 16;
  o.setUint32(0, flavor);
  o.setUint16(4, numTables);
  o.setUint16(6, searchRange);
  o.setUint16(8, entrySelector);
  o.setUint16(10, numTables * 16 - searchRange);
  let at = headerSize;
  let headAt = -1;
  tables.forEach((t, i) => {
    const data = new Uint8Array(t.data);
    if (t.tag === "head") {
      new DataView(data.buffer).setUint32(8, 0); // checkSumAdjustment, set below
      headAt = at;
    }
    const r = 12 + i * 16;
    for (let c = 0; c < 4; c++) o.setUint8(r + c, t.tag.charCodeAt(c));
    o.setUint32(r + 4, checksum(data));
    o.setUint32(r + 8, at);
    o.setUint32(r + 12, data.length);
    out.set(data, at);
    at += pad4(data.length);
  });
  if (headAt >= 0) o.setUint32(headAt + 8, (0xb1b0afba - checksum(out)) >>> 0);
  return out;
}

/**
 * Add the typographic family and subfamily names (IDs 16 and 17). Fontsource's static Medium
 * and SemiBold files are named "Inter Medium"/"Inter SemiBold" with no typographic family,
 * so resvg (which takes the family from the file, not from CSS) wouldn't find them as Inter.
 */
export function withTypographicNames(
  name: Uint8Array,
  family: string,
  subfamily: string,
): Uint8Array {
  const v = new DataView(name.buffer, name.byteOffset, name.byteLength);
  const count = v.getUint16(2);
  const storage = v.getUint16(4);
  type Rec = {
    platform: number;
    encoding: number;
    language: number;
    id: number;
    bytes: Uint8Array;
  };
  const recs: Rec[] = [];
  for (let i = 0; i < count; i++) {
    const r = 6 + i * 12;
    const id = v.getUint16(r + 6);
    if (id === 16 || id === 17) continue;
    const start = storage + v.getUint16(r + 10);
    recs.push({
      platform: v.getUint16(r),
      encoding: v.getUint16(r + 2),
      language: v.getUint16(r + 4),
      id,
      bytes: name.slice(start, start + v.getUint16(r + 8)),
    });
  }
  const utf16be = (s: string) => {
    const b = new Uint8Array(s.length * 2);
    for (let i = 0; i < s.length; i++) new DataView(b.buffer).setUint16(i * 2, s.charCodeAt(i));
    return b;
  };
  recs.push(
    { platform: 3, encoding: 1, language: 0x409, id: 16, bytes: utf16be(family) },
    { platform: 3, encoding: 1, language: 0x409, id: 17, bytes: utf16be(subfamily) },
  );
  recs.sort(
    (a, b) =>
      a.platform - b.platform || a.encoding - b.encoding || a.language - b.language || a.id - b.id,
  );
  const header = 6 + recs.length * 12;
  const out = new Uint8Array(header + recs.reduce((s, r) => s + r.bytes.length, 0));
  const o = new DataView(out.buffer);
  o.setUint16(0, 0);
  o.setUint16(2, recs.length);
  o.setUint16(4, header);
  let at = 0;
  recs.forEach((r, i) => {
    const e = 6 + i * 12;
    o.setUint16(e, r.platform);
    o.setUint16(e + 2, r.encoding);
    o.setUint16(e + 4, r.language);
    o.setUint16(e + 6, r.id);
    o.setUint16(e + 8, r.bytes.length);
    o.setUint16(e + 10, at);
    out.set(r.bytes, header + at);
    at += r.bytes.length;
  });
  return out;
}

const SUBFAMILY: Record<number, string> = {
  400: "Regular",
  500: "Medium",
  600: "SemiBold",
  700: "Bold",
};

/** A fontsource WOFF → the TTF resvg loads, named so it's found as family "Inter". */
export function interTtf(woff: Uint8Array, weight: number): Uint8Array {
  const { flavor, tables } = woffTables(woff);
  const sub = SUBFAMILY[weight];
  if (!sub) throw new Error(`no subfamily name for weight ${weight}`);
  return buildSfnt(
    flavor,
    tables.map((t) =>
      t.tag === "name" ? { tag: t.tag, data: withTypographicNames(t.data, "Inter", sub) } : t,
    ),
  );
}

/** The unicode-range of each subset, from fontsource's CSS (the same for every weight). */
function unicodeRanges(): Record<string, string> {
  const css = readFileSync(join(src, "400.css"), "utf8");
  const ranges: Record<string, string> = {};
  for (const m of css.matchAll(/\/\* inter-([a-z-]+)-400-normal \*\/[^}]*unicode-range: ([^;]+);/g))
    ranges[m[1] as string] = (m[2] as string).replace(/\s+/g, "");
  return ranges;
}

const toArrayBuffer = (b: Uint8Array) =>
  b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

/** Codepoints whose kerning is recorded: printable ASCII and Latin-1. */
const KERN_CHARS = [
  ...Array.from({ length: 0x7f - 0x20 }, (_, i) => 0x20 + i),
  ...Array.from({ length: 0x100 - 0xa0 }, (_, i) => 0xa0 + i),
];

/** A table's bytes from an sfnt, by tag. */
export function sfntTable(sfnt: Uint8Array, tag: string): DataView | undefined {
  const v = new DataView(sfnt.buffer, sfnt.byteOffset, sfnt.byteLength);
  for (let i = 0; i < v.getUint16(4); i++) {
    const r = 12 + i * 16;
    const t = String.fromCharCode(...sfnt.subarray(r, r + 4));
    if (t === tag)
      return new DataView(sfnt.buffer, sfnt.byteOffset + v.getUint32(r + 8), v.getUint32(r + 12));
  }
  return undefined;
}

/**
 * Pair kerning from GPOS `kern` lookups (PairPos formats 1 and 2, possibly behind extension
 * lookups), applied the way shapers do: within a lookup the first subtable covering the left
 * glyph decides; separate lookups add up. opentype.js reads only part of Inter's GPOS.
 */
export function gposKerning(gpos: DataView): (left: number, right: number) => number {
  const u16 = (o: number) => gpos.getUint16(o);
  const i16 = (o: number) => gpos.getInt16(o);
  const featureList = u16(6);
  const lookupList = u16(8);

  const lookups = new Set<number>();
  for (let i = 0; i < u16(featureList); i++) {
    const r = featureList + 2 + i * 6;
    const tag = String.fromCharCode(
      gpos.getUint8(r),
      gpos.getUint8(r + 1),
      gpos.getUint8(r + 2),
      gpos.getUint8(r + 3),
    );
    if (tag !== "kern") continue;
    const f = featureList + u16(r + 4);
    for (let j = 0; j < u16(f + 2); j++) lookups.add(u16(f + 4 + j * 2));
  }

  const coverage = (o: number, g: number): number => {
    if (u16(o) === 1) {
      for (let i = 0; i < u16(o + 2); i++) if (u16(o + 4 + i * 2) === g) return i;
    } else {
      for (let i = 0; i < u16(o + 2); i++) {
        const r = o + 4 + i * 6;
        if (g >= u16(r) && g <= u16(r + 2)) return u16(r + 4) + g - u16(r);
      }
    }
    return -1;
  };
  const classOf = (o: number, g: number): number => {
    if (u16(o) === 1) {
      const start = u16(o + 2);
      return g >= start && g < start + u16(o + 4) ? u16(o + 6 + (g - start) * 2) : 0;
    }
    for (let i = 0; i < u16(o + 2); i++) {
      const r = o + 4 + i * 6;
      if (g >= u16(r) && g <= u16(r + 2)) return u16(r + 4);
    }
    return 0;
  };
  const bits = (f: number) => [...f.toString(2)].filter((b) => b === "1").length;
  /** XAdvance of a ValueRecord (0 if the format has none) */
  const xAdvance = (o: number, format: number): number => {
    if (!(format & 4)) return 0;
    return i16(o + 2 * bits(format & 3));
  };

  /** undefined: the subtable doesn't cover the left glyph */
  const pairPos = (st: number, left: number, right: number): number | undefined => {
    const fmt = u16(st);
    const cov = coverage(st + u16(st + 2), left);
    if (cov < 0) return undefined;
    const vf1 = u16(st + 4);
    const vf2 = u16(st + 6);
    const size = 2 * (bits(vf1) + bits(vf2));
    if (fmt === 1) {
      const set = st + u16(st + 10 + cov * 2);
      for (let i = 0; i < u16(set); i++) {
        const r = set + 2 + i * (2 + size);
        if (u16(r) === right) return xAdvance(r + 2, vf1);
      }
      return undefined;
    }
    const c1 = classOf(st + u16(st + 8), left);
    const c2 = classOf(st + u16(st + 10), right);
    const class2Count = u16(st + 14);
    return xAdvance(st + 16 + (c1 * class2Count + c2) * size, vf1);
  };

  return (left, right) => {
    let total = 0;
    for (const li of [...lookups].sort((a, b) => a - b)) {
      const l = lookupList + u16(lookupList + 2 + li * 2);
      const lookupType = u16(l);
      for (let s = 0; s < u16(l + 4); s++) {
        let st = l + u16(l + 6 + s * 2);
        let type = lookupType;
        if (type === 9) {
          type = u16(st + 2);
          st += gpos.getUint32(st + 4);
        }
        if (type !== 2) continue;
        const k = pairPos(st, left, right);
        if (k !== undefined) {
          total += k;
          break;
        }
      }
    }
    return total;
  };
}

interface KernClasses {
  left: string[];
  right: string[];
  pairs: number[];
}

/** Rows (and columns) that are identical become one class; only non-zero pairs are kept. */
function kernClasses(chars: string[], matrix: number[][]): KernClasses {
  const group = (key: (i: number) => string) => {
    const classes = new Map<string, number[]>();
    chars.forEach((_, i) => {
      const k = key(i);
      if (/^[0,]*$/.test(k)) return; // never kerns on this side
      classes.set(k, [...(classes.get(k) ?? []), i]);
    });
    return [...classes.values()];
  };
  const rows = group((i) => (matrix[i] as number[]).join(","));
  const cols = group((j) => matrix.map((r) => r[j]).join(","));
  const pairs: number[] = [];
  for (const [lc, r] of rows.entries())
    for (const [rc, c] of cols.entries()) {
      const k = (matrix[r[0] as number] as number[])[c[0] as number] as number;
      if (k) pairs.push(lc, rc, k);
    }
  const members = (cls: number[][]) => cls.map((ix) => ix.map((i) => chars[i]).join(""));
  return { left: members(rows), right: members(cols), pairs };
}

/**
 * Inter's default contextual alternates (calt) draw these sequences as one arrow glyph, so
 * they're measured as that glyph. Checked against Chromium; longest sequences first.
 */
const ARROWS: [sequence: string, glyph: string][] = [
  ["<==>", "uni27FA"],
  ["<-->", "uni27F7"],
  ["--->", "rightLongArrow2"],
  ["<---", "leftLongArrow2"],
  ["<=>", "arrowdblboth"],
  ["<->", "arrowboth"],
  ["-->", "uni27F6"],
  ["<--", "uni27F5"],
  ["==>", "uni27F9"],
  ["<==", "uni27F8"],
  ["\u2014>", "uni27F6"],
  ["->", "arrowright"],
  ["<-", "arrowleft"],
  ["=>", "arrowdblright"],
];

function main() {
  const ranges = unicodeRanges();
  rmSync(files, { recursive: true, force: true });
  mkdirSync(files, { recursive: true });
  mkdirSync(coreText, { recursive: true });
  copyFileSync(join(src, "LICENSE"), join(files, "LICENSE-Inter.txt"));

  const faces: { weight: number; subset: string; unicodeRange: string; file: string }[] = [];
  const weights: Record<
    number,
    { advances: [number, ...number[]][]; kerning: KernClasses; ligatures: [string, number][] }
  > = {};
  let unitsPerEm = 0;

  for (const weight of WEIGHTS) {
    const advances = new Map<number, number>();
    let latin: { font: opentype.Font; kerning: (l: number, r: number) => number } | undefined;
    for (const subset of SUBSETS) {
      const unicodeRange = ranges[subset];
      if (!unicodeRange) throw new Error(`no unicode-range for ${subset}`);
      const base = `inter-${subset}-${weight}-normal`;
      const name = `inter-${subset}-${weight}`;
      copyFileSync(join(src, "files", `${base}.woff2`), join(files, `${name}.woff2`));
      const sfnt = interTtf(readFileSync(join(src, "files", `${base}.woff`)), weight);
      writeFileSync(join(files, `${name}.ttf`), sfnt);
      faces.push({ weight, subset, unicodeRange, file: name });

      const font = opentype.parse(toArrayBuffer(sfnt));
      if (unitsPerEm && font.unitsPerEm !== unitsPerEm) throw new Error("unitsPerEm differs");
      unitsPerEm = font.unitsPerEm;
      if (subset === "latin") {
        const gpos = sfntTable(sfnt, "GPOS");
        if (!gpos) throw new Error("no GPOS table");
        latin = { font, kerning: gposKerning(gpos) };
      }
      for (let i = 0; i < font.glyphs.length; i++) {
        const g = font.glyphs.get(i);
        if (g.advanceWidth === undefined) continue;
        // The first subset to cover a codepoint wins, as with unicode-range in CSS.
        for (const u of g.unicodes) if (!advances.has(u)) advances.set(u, g.advanceWidth);
      }
    }
    if (!latin) throw new Error("no latin subset");

    // Runs of consecutive codepoints: [first, advance, advance, …]
    const runs: [number, ...number[]][] = [];
    for (const u of [...advances.keys()].sort((a, b) => a - b)) {
      const last = runs.at(-1);
      if (last && last[0] + last.length - 1 === u) last.push(advances.get(u) as number);
      else runs.push([u, advances.get(u) as number]);
    }

    // Kerning between the KERN_CHARS, grouped into classes of characters that kern alike
    // (accented letters usually kern like their base letter), as the font itself stores it.
    const { font, kerning } = latin;
    const chars = KERN_CHARS.map((u) => String.fromCodePoint(u)).filter((c) => font.hasChar(c));
    const ids = chars.map((c) => font.charToGlyph(c).index);
    const matrix = ids.map((a) => ids.map((b) => kerning(a, b)));
    const kern = kernClasses(chars, matrix);
    const byName = new Map<string, number>();
    for (let i = 0; i < font.glyphs.length; i++) {
      const g = font.glyphs.get(i);
      if (g.name && g.advanceWidth !== undefined) byName.set(g.name, g.advanceWidth);
    }
    const ligatures = ARROWS.map(([seq, name]): [string, number] => {
      const a = byName.get(name);
      if (a === undefined) throw new Error(`no glyph ${name} in Inter ${weight}`);
      return [seq, a];
    });
    weights[weight] = { advances: runs, kerning: kern, ligatures };
    console.log(
      `Inter ${weight}: ${advances.size} glyphs, ${kern.left.length}×${kern.right.length} kerning classes, ${kern.pairs.length / 3} pairs`,
    );
  }

  writeFileSync(
    join(root, "src/faces.ts"),
    `// Generated by scripts/build-fonts.ts from @fontsource/inter ${VERSION}. Do not edit.
import type { FontFaceInfo } from "./index.ts";

export const FACES: readonly FontFaceInfo[] = ${JSON.stringify(faces, null, 2)};
`,
  );

  const body = JSON.stringify({
    family: "Inter",
    source: `@fontsource/inter ${VERSION}`,
    unitsPerEm,
    weights,
  });
  writeFileSync(
    join(coreText, "metrics.ts"),
    `// Generated by packages/fonts/scripts/build-fonts.ts from @fontsource/inter ${VERSION}. Do not edit.
// Advance widths (font units, as runs of consecutive codepoints) and kerning pairs for the
// Latin and Latin Extended subsets of Inter, per weight.
import type { FontMetrics } from "./measure.ts";

export const INTER: FontMetrics = /* @__PURE__ */ JSON.parse(${JSON.stringify(body)});
`,
  );
}

if (import.meta.main) main();
