/**
 * SVG icon files → recolourable `<symbol>` bodies (PLAN.md §8.1).
 *
 * Icons come from packs, folders, zips and URLs, and end up inside the preview's DOM as well
 * as exported files, so this is a whitelist rebuild rather than a pass-through: the file is
 * tokenised, and only known shape/paint elements and attributes are written back out.
 * Scripts, event handlers, foreign content, external references and anything unrecognised
 * are dropped. `<style>` class/tag rules and `style=""` declarations are inlined as
 * presentation attributes, since vendor icons (Illustrator, Inkscape) rely on them.
 *
 * An icon that paints with at most one colour is monochrome: that colour becomes
 * `currentColor`, so `color` / `iconColor` recolour it.
 */
import type { LoadedIcon } from "./icons.ts";

interface El {
  name: string;
  attrs: Map<string, string>;
  children: El[];
  text: string;
}

const SHAPES = new Set(["path", "rect", "circle", "ellipse", "line", "polyline", "polygon"]);
const CONTAINERS = new Set(["g", "defs", "clipPath", "mask", "linearGradient", "radialGradient"]);
const ELEMENTS = new Set([...SHAPES, ...CONTAINERS, "stop", "use", "image"]);

const GEOMETRY = new Set([
  "id",
  "d",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "fx",
  "fy",
  "width",
  "height",
  "points",
  "transform",
  "offset",
  "pathLength",
  "gradientUnits",
  "gradientTransform",
  "spreadMethod",
  "clipPathUnits",
  "maskUnits",
  "maskContentUnits",
  "preserveAspectRatio",
]);

const PAINT_PROPS = new Set([
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-dasharray",
  "stroke-dashoffset",
  "opacity",
  "clip-rule",
  "clip-path",
  "mask",
  "stop-color",
  "stop-opacity",
  "display",
  "visibility",
]);

const LOCAL_URL = /^url\(\s*['"]?#([\w.:-]+)['"]?\s*\)$/;
const RASTER_DATA = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/;

const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>|<\?[\s\S]*?\?>|<\/\s*([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
const ATTR = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code =
        e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Tokenise into an element tree. Returns undefined for malformed input or DTD tricks. */
function parseXml(text: string): El | undefined {
  const root: El = { name: "#root", attrs: new Map(), children: [], text: "" };
  const stack: El[] = [root];
  TOKEN.lastIndex = 0;
  let pos = 0;
  for (let m = TOKEN.exec(text); m; m = TOKEN.exec(text)) {
    if (m.index !== pos) return undefined;
    pos = TOKEN.lastIndex;
    const top = stack[stack.length - 1] as El;
    const tok = m[0];
    if (tok.startsWith("<!--") || tok.startsWith("<?")) continue;
    if (m[1] !== undefined) {
      top.text += m[1];
    } else if (tok.startsWith("<!")) {
      if (/<!ENTITY/i.test(tok) || tok.includes("[")) return undefined;
    } else if (m[2] !== undefined) {
      if (stack.length === 1 || top.name !== m[2]) return undefined;
      stack.pop();
    } else if (m[3] !== undefined) {
      const attrs = new Map<string, string>();
      ATTR.lastIndex = 0;
      for (let a = ATTR.exec(m[4] ?? ""); a; a = ATTR.exec(m[4] ?? ""))
        attrs.set(a[1] as string, decode(a[2] ?? a[3] ?? ""));
      const el: El = { name: m[3], attrs, children: [], text: "" };
      top.children.push(el);
      if (!m[5]) stack.push(el);
    } else {
      top.text += decode(m[6] ?? "");
    }
  }
  if (pos !== text.length || stack.length !== 1) return undefined;
  return root;
}

/** `prop: value; …` → entries, lower-cased names. */
function declarations(css: string): [string, string][] {
  return css
    .split(";")
    .map((d) => {
      const i = d.indexOf(":");
      return i < 0
        ? undefined
        : ([d.slice(0, i).trim().toLowerCase(), d.slice(i + 1).trim()] as [string, string]);
    })
    .filter((d): d is [string, string] => !!d && d[0] !== "" && d[1] !== "");
}

interface CssRules {
  tag: Map<string, [string, string][]>;
  cls: Map<string, [string, string][]>;
}

/** Only simple `.class` and `tag` selectors (in comma lists) are understood. */
function parseCss(css: string): CssRules {
  const rules: CssRules = { tag: new Map(), cls: new Map() };
  const body = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@[^{]*\{(?:[^{}]*\{[^}]*\})*[^}]*\}/g, "");
  for (const m of body.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const decls = declarations(m[2] as string);
    for (const sel of (m[1] as string).split(",").map((s) => s.trim())) {
      const target = /^\.[\w-]+$/.test(sel)
        ? rules.cls
        : /^[a-zA-Z]+$/.test(sel)
          ? rules.tag
          : undefined;
      if (!target) continue;
      const key = sel.replace(/^\./, "");
      target.set(key, [...(target.get(key) ?? []), ...decls]);
    }
  }
  return rules;
}

function collectStyles(el: El, out: string[]) {
  if (el.name === "style") out.push(el.text);
  for (const c of el.children) collectStyles(c, out);
}

function safePaintValue(prop: string, value: string): string | undefined {
  const v = value.replace(/\s*!important\s*$/i, "").trim();
  if (v === "" || /[<>]|expression\s*\(|javascript:/i.test(v)) return undefined;
  if (v.includes("url(")) {
    const m = LOCAL_URL.exec(v);
    return m && (prop === "fill" || prop === "stroke" || prop === "clip-path" || prop === "mask")
      ? `url(#${m[1]})`
      : undefined;
  }
  return v;
}

/** The element's attributes after CSS cascading, filtered to the whitelist. */
function cleanAttrs(el: El, css: CssRules): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of el.attrs) {
    if (GEOMETRY.has(k)) out.set(k, v);
    else if (PAINT_PROPS.has(k)) {
      const safe = safePaintValue(k, v);
      if (safe !== undefined) out.set(k, safe);
    } else if (k === "href" || k === "xlink:href") {
      const v2 = v.trim();
      if (el.name === "image" ? RASTER_DATA.test(v2) : /^#[\w.:-]+$/.test(v2))
        out.set("href", v2.replace(/\s+/g, ""));
    }
  }
  const cascaded: [string, string][] = [
    ...(css.tag.get(el.name) ?? []),
    ...(el.attrs.get("class") ?? "")
      .split(/\s+/)
      .filter(Boolean)
      .flatMap((c) => css.cls.get(c) ?? []),
    ...declarations(el.attrs.get("style") ?? ""),
  ];
  for (const [k, v] of cascaded) {
    if (!PAINT_PROPS.has(k)) continue;
    const safe = safePaintValue(k, v);
    if (safe !== undefined) out.set(k, safe);
  }
  return out;
}

const NAMED: Record<string, string> = { black: "#000000", white: "#ffffff" };
function normColor(c: string): string {
  const v = c.trim().toLowerCase();
  if (NAMED[v]) return NAMED[v];
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v);
  return short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : v;
}
const isNone = (c: string) => c === "none" || c === "transparent";

interface Clean {
  name: string;
  attrs: Map<string, string>;
  children: Clean[];
}

interface Paint {
  colors: Set<string>;
  complex: boolean;
}

function rebuild(
  el: El,
  css: CssRules,
  inherited: { fill: string; stroke: string },
  paint: Paint,
): Clean | undefined {
  if (!ELEMENTS.has(el.name)) return undefined;
  const attrs = cleanAttrs(el, css);
  if (el.name === "use" && !attrs.has("href")) return undefined;
  if (el.name === "image") {
    if (!attrs.has("href")) return undefined;
    paint.complex = true;
  }
  const fill = attrs.get("fill") ?? inherited.fill;
  const stroke = attrs.get("stroke") ?? inherited.stroke;
  if (SHAPES.has(el.name)) {
    for (const p of [fill, stroke]) {
      if (isNone(normColor(p)) || normColor(p) === "currentcolor") continue;
      if (p.startsWith("url(")) paint.complex = true;
      else paint.colors.add(normColor(p));
    }
  }
  if (el.name === "stop") paint.complex = true;
  // Clip paths and masks only contribute shape, never colour.
  const unpainted = el.name === "clipPath" || el.name === "mask";
  const childPaint = unpainted ? { colors: new Set<string>(), complex: false } : paint;
  const children = el.children
    .map((c) => rebuild(c, css, { fill, stroke }, childPaint))
    .filter((c): c is Clean => !!c);
  if (CONTAINERS.has(el.name) && children.length === 0 && el.name !== "g") return undefined;
  return { name: el.name, attrs, children };
}

function serialize(el: Clean, recolor: string | undefined): string {
  const attrs = [...el.attrs]
    .map(([k, v]) => {
      const out =
        recolor !== undefined &&
        (k === "fill" || k === "stroke") &&
        (normColor(v) === recolor || normColor(v) === "currentcolor")
          ? "currentColor"
          : v;
      return ` ${k}="${esc(out)}"`;
    })
    .join("");
  if (el.children.length === 0) return `<${el.name}${attrs}/>`;
  return `<${el.name}${attrs}>${el.children.map((c) => serialize(c, recolor)).join("")}</${el.name}>`;
}

/** Drop ids nothing refers to (editor exports are full of them), keeping output small. */
function pruneIds(roots: Clean[]) {
  const refs = new Set<string>();
  const collect = (el: Clean) => {
    for (const [k, v] of el.attrs) {
      if (k === "href" && v.startsWith("#")) refs.add(v.slice(1));
      for (const m of v.matchAll(/url\(#([^)]+)\)/g)) refs.add(m[1] as string);
    }
    el.children.forEach(collect);
  };
  const prune = (el: Clean) => {
    const id = el.attrs.get("id");
    if (id !== undefined && !refs.has(id)) el.attrs.delete("id");
    el.children.forEach(prune);
  };
  roots.forEach(collect);
  roots.forEach(prune);
}

const num = (s: string | undefined) => {
  const v = Number.parseFloat(s ?? "");
  return Number.isFinite(v) && v > 0 ? v : undefined;
};

export interface ParseSvgOptions {
  /** force (true) or forbid (false) recolouring; by default it's detected */
  monochrome?: boolean;
}

/** Parse and sanitise an SVG file. Undefined if it isn't a usable SVG. */
export function parseSvgIcon(text: string, opts: ParseSvgOptions = {}): LoadedIcon | undefined {
  const doc = parseXml(text.replace(/^﻿/, ""));
  const svg = doc?.children.find((c) => c.name === "svg");
  if (!svg) return undefined;

  let viewBox = svg.attrs
    .get("viewBox")
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  if (viewBox?.length !== 4 || viewBox.some((v) => !Number.isFinite(v))) {
    const w = num(svg.attrs.get("width"));
    const h = num(svg.attrs.get("height"));
    if (!w || !h) return undefined;
    viewBox = [0, 0, w, h];
  }
  if (!((viewBox[2] as number) > 0 && (viewBox[3] as number) > 0)) return undefined;

  const styles: string[] = [];
  collectStyles(svg, styles);
  const css = parseCss(styles.join("\n"));

  const rootAttrs = cleanAttrs({ ...svg, name: "g" }, css);
  for (const k of rootAttrs.keys()) if (!PAINT_PROPS.has(k)) rootAttrs.delete(k);
  const paint: Paint = { colors: new Set(), complex: false };
  const inherited = {
    fill: rootAttrs.get("fill") ?? "black",
    stroke: rootAttrs.get("stroke") ?? "none",
  };
  const children = svg.children
    .map((c) => rebuild(c, css, inherited, paint))
    .filter((c): c is Clean => !!c);
  if (children.length === 0) return undefined;
  pruneIds(children);

  const detected = !paint.complex && paint.colors.size <= 1;
  const monochrome = opts.monochrome ?? detected;
  const recolor = monochrome ? ([...paint.colors][0] ?? "#000000") : undefined;
  if (monochrome && !rootAttrs.has("fill")) rootAttrs.set("fill", "currentColor");
  const wrapper: Clean = { name: "g", attrs: rootAttrs, children };
  const body =
    rootAttrs.size > 0
      ? serialize(wrapper, recolor)
      : children.map((c) => serialize(c, recolor)).join("");
  return { viewBox: viewBox.join(" "), body, monochrome };
}

/**
 * Prefix every id in a sanitised body (and the references to it) so several icons can share
 * one document. Relies on parseSvgIcon's output format: ids only appear as id="…", and
 * references only as href="#…" or url(#…).
 */
export function scopeIconIds(body: string, prefix: string): string {
  if (!body.includes(' id="')) return body;
  return body
    .replace(/ id="([^"]+)"/g, ` id="${prefix}-$1"`)
    .replace(/ href="#([^"]+)"/g, ` href="#${prefix}-$1"`)
    .replace(/url\(#([^)]+)\)/g, `url(#${prefix}-$1)`);
}
