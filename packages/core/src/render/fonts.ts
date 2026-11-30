/**
 * Font embedding for exports. A standalone SVG (or one drawn into a canvas for PNG, or shown
 * with <img>) can't use the page's fonts, so labels fall back to whatever is installed unless
 * the font travels inside the file. The platform supplies the font data (packages/fonts);
 * this only picks the faces the diagram's text needs and writes the @font-face rules.
 */

export interface FontFaceData {
  family: string;
  weight: number;
  /** CSS unicode-range, e.g. "U+0000-00FF,U+0131" */
  unicodeRange: string;
  /** the WOFF2 file, base64 */
  woff2: string;
}

const unescapeXml = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|apos|#(\d+)|#x([0-9a-f]+));/gi, (m, name, dec, hex) => {
    if (dec) return String.fromCodePoint(Number(dec));
    if (hex) return String.fromCodePoint(Number.parseInt(hex, 16));
    return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[name as string] ?? m;
  });

/** The codepoints drawn at each font-weight by the SVG's own <text> elements. */
export function textByWeight(svg: string): Map<number, Set<number>> {
  const used = new Map<number, Set<number>>();
  for (const m of svg.matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g)) {
    const weight = Number(/\bfont-weight="(\d+)"/.exec(m[1] as string)?.[1] ?? 400);
    let set = used.get(weight);
    if (!set) {
      set = new Set();
      used.set(weight, set);
    }
    for (const ch of unescapeXml(m[2] as string)) set.add(ch.codePointAt(0) ?? 0);
  }
  return used;
}

/** "U+0000-00FF,U+0131" → [[0, 255], [305, 305]] */
export function parseUnicodeRange(range: string): [number, number][] {
  return range.split(",").flatMap((part) => {
    const m = /^\s*U\+([0-9a-f?]+)(?:-([0-9a-f]+))?\s*$/i.exec(part);
    if (!m) return [];
    const a = m[1] as string;
    if (a.includes("?"))
      return [
        [Number.parseInt(a.replace(/\?/g, "0"), 16), Number.parseInt(a.replace(/\?/g, "f"), 16)],
      ];
    const from = Number.parseInt(a, 16);
    return [[from, m[2] ? Number.parseInt(m[2], 16) : from]];
  });
}

/** The faces needed to draw the SVG's text: the nearest weight, and only ranges in use. */
export function facesFor(svg: string, faces: readonly FontFaceData[]): FontFaceData[] {
  const weights = [...new Set(faces.map((f) => f.weight))];
  if (weights.length === 0) return [];
  const needed = new Set<FontFaceData>();
  for (const [weight, cps] of textByWeight(svg)) {
    const nearest = weights.reduce((best, w) =>
      Math.abs(w - weight) < Math.abs(best - weight) ? w : best,
    );
    for (const f of faces) {
      if (f.weight !== nearest) continue;
      const ranges = parseUnicodeRange(f.unicodeRange);
      for (const cp of cps)
        if (ranges.some(([a, b]) => cp >= a && cp <= b)) {
          needed.add(f);
          break;
        }
    }
  }
  return faces.filter((f) => needed.has(f));
}

/**
 * Embed the faces the SVG's text needs as @font-face rules with data: URLs, just after the
 * <title>/<metadata>. Returns the SVG unchanged if no face is needed.
 */
export function embedFonts(svg: string, faces: readonly FontFaceData[]): string {
  const use = facesFor(svg, faces);
  if (use.length === 0) return svg;
  const css = use
    .map(
      (f) =>
        `@font-face{font-family:"${f.family}";font-style:normal;font-weight:${f.weight};` +
        `unicode-range:${f.unicodeRange};src:url(data:font/woff2;base64,${f.woff2}) format("woff2")}`,
    )
    .join("");
  const open = /^<svg\b[^>]*>(?:<title>[^<]*<\/title>)?(?:<metadata>[^<]*<\/metadata>)?/.exec(svg);
  if (!open) return svg;
  const at = open[0].length;
  return `${svg.slice(0, at)}<style>${css}</style>${svg.slice(at)}`;
}
