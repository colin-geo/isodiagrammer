/** Node access to the bundled font files: TTF paths for resvg, WOFF2 data for embedding. */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { FontFaceData } from "@isodiagrammer/core";
import { FACES } from "./faces.ts";
import { FONT_FAMILY } from "./index.ts";

const file = (name: string) => fileURLToPath(new URL(`../files/${name}`, import.meta.url));

/** TrueType files, for resvg's `font.fontFiles` (resvg can't read WOFF). */
export const ttfFiles = (): string[] => FACES.map((f) => file(`${f.file}.ttf`));

let cached: Promise<FontFaceData[]> | undefined;

/** Every face as WOFF2 data, for core's `embedFonts`. */
export function embeddableFonts(): Promise<FontFaceData[]> {
  cached ??= Promise.all(
    FACES.map(async (f) => ({
      family: FONT_FAMILY,
      weight: f.weight,
      unicodeRange: f.unicodeRange,
      woff2: (await readFile(file(`${f.file}.woff2`))).toString("base64"),
    })),
  );
  return cached;
}
