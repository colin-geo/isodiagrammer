/**
 * Label measurement from the bundled font's metrics (PLAN.md §5.2 `text/`). The same table is
 * used in Node and the browser, so layout never depends on canvas `measureText` or on which
 * fonts happen to be installed; renderers draw with the same font (packages/fonts).
 */
import { INTER } from "./metrics.ts";

export interface FontMetrics {
  family: string;
  /** where the metrics came from, e.g. "@fontsource/inter 5.3.0" */
  source: string;
  unitsPerEm: number;
  weights: Record<
    string,
    {
      /** runs of consecutive codepoints: [first, advance, advance, …] in font units */
      advances: number[][];
      /**
       * Kerning classes: `left`/`right` list each class's characters, and `pairs` holds
       * flattened [leftClass, rightClass, value] triples (font units).
       */
      kerning: { left: string[]; right: string[]; pairs: number[] };
      /** sequences the font draws as one glyph by default (arrows), longest first */
      ligatures: [sequence: string, advance: number][];
    }
  >;
}

interface Table {
  advances: Map<number, number>;
  kerning: Map<string, number>;
  ligatures: [string, number][];
}

// Everything is computed on first use, so bundles that never measure text (the web app's
// main thread) can drop the metrics entirely.
const tables = new Map<number, Table>();
let available: number[] | undefined;

function table(weight: number): Table {
  available ??= Object.keys(INTER.weights).map(Number);
  const w = available.reduce((best, x) =>
    Math.abs(x - weight) < Math.abs(best - weight) ? x : best,
  );
  let t = tables.get(w);
  if (t) return t;
  const raw = INTER.weights[w];
  if (!raw) throw new Error(`no metrics for weight ${w}`);
  const advances = new Map<number, number>();
  for (const [first = 0, ...run] of raw.advances)
    for (const [i, a] of run.entries()) advances.set(first + i, a);
  const kerning = new Map<string, number>();
  const { left, right, pairs } = raw.kerning;
  for (let i = 0; i < pairs.length; i += 3)
    for (const a of left[pairs[i] as number] ?? "")
      for (const b of right[pairs[i + 1] as number] ?? "")
        kerning.set(a + b, pairs[i + 2] as number);
  t = { advances, kerning, ligatures: raw.ligatures };
  tables.set(w, t);
  return t;
}

/** Width (in em) of a character the bundled font doesn't cover; another font will draw it. */
function fallbackEm(cp: number): number {
  if ((cp >= 0x300 && cp <= 0x36f) || cp === 0x200b || cp === 0x200d || cp === 0xfe0f) return 0;
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe4f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  )
    return 1;
  return 0.6;
}

/**
 * The advance width of `text` at `size` px in the bundled font, with kerning and the arrow
 * ligatures. Whitespace is collapsed and trimmed, as SVG `<text>` does by default.
 */
export function textWidth(text: string, size: number, weight = 400): number {
  const t = table(weight);
  const em = INTER.unitsPerEm;
  const s = text.replace(/[ \t\n\r]+/g, " ").trim();
  let units = 0;
  let prev = "";
  let i = 0;
  outer: while (i < s.length) {
    for (const [seq, advance] of t.ligatures)
      if (s.startsWith(seq, i)) {
        units += advance;
        prev = "";
        i += seq.length;
        continue outer;
      }
    const cp = s.codePointAt(i) ?? 0;
    const ch = String.fromCodePoint(cp);
    units += t.advances.get(cp) ?? fallbackEm(cp) * em;
    if (prev) units += t.kerning.get(prev + ch) ?? 0;
    prev = ch;
    i += ch.length;
  }
  return (units / em) * size;
}

/** Where the metrics came from, e.g. "@fontsource/inter 5.3.0"; renderers must draw with it. */
export const fontMetricsSource = (): string => INTER.source;
