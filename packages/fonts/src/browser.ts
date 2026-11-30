/**
 * Browser access to the bundled font: register it for the page (the live preview draws with
 * the page's fonts), and load it as data for embedding in exports.
 */
import type { FontFaceData } from "@isodiagrammer/core";
import { FACES } from "./faces.ts";
import { FONT_FAMILY, type FontFaceInfo } from "./index.ts";

/** Bundlers (Vite) turn this into a hashed asset URL per file. */
export const woff2Url = (f: FontFaceInfo): string =>
  new URL(`../files/${f.file}.woff2`, import.meta.url).href;

/** Make "Inter" available to the document; each face downloads only when text needs it. */
export function registerFonts(fonts: FontFaceSet = document.fonts): void {
  for (const f of FACES)
    fonts.add(
      new FontFace(FONT_FAMILY, `url(${woff2Url(f)}) format("woff2")`, {
        weight: String(f.weight),
        unicodeRange: f.unicodeRange,
      }),
    );
}

const toBase64 = (bytes: Uint8Array): string => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

let cached: Promise<FontFaceData[]> | undefined;

/** Every face as WOFF2 data, for core's `embedFonts` (cached after the first call). */
export function embeddableFonts(): Promise<FontFaceData[]> {
  cached ??= Promise.all(
    FACES.map(async (f) => {
      const res = await fetch(woff2Url(f));
      if (!res.ok) throw new Error(`Couldn't load ${f.file}.woff2 (${res.status})`);
      return {
        family: FONT_FAMILY,
        weight: f.weight,
        unicodeRange: f.unicodeRange,
        woff2: toBase64(new Uint8Array(await res.arrayBuffer())),
      };
    }),
  ).catch((e) => {
    cached = undefined;
    throw e;
  });
  return cached;
}
