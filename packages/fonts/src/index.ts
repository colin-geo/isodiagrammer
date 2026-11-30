/**
 * @isodiagrammer/fonts: the label font. The engine measures labels with Inter's metrics
 * (core/src/text/metrics.ts, generated from these same files by scripts/build-fonts.ts), so
 * every renderer must draw with these files for labels to fit their boxes.
 */
export { FACES } from "./faces.ts";

export interface FontFaceInfo {
  weight: number;
  subset: string;
  /** CSS unicode-range */
  unicodeRange: string;
  /** file name without extension, under files/ (.woff2 and .ttf) */
  file: string;
}

export const FONT_FAMILY = "Inter";

/** For credits pages and SVG metadata. */
export const FONT_INFO = {
  name: "Inter",
  version: "4",
  license: "OFL-1.1",
  homepage: "https://rsms.me/inter/",
  attribution: "Copyright 2016 The Inter Project Authors",
} as const;
