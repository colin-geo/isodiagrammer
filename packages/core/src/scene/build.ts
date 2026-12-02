/**
 * Stage 5 (PLAN.md §5.2, §6.3): laid-out model → layered drawing primitives.
 *   floor   grid → groups (outer→inner) → planes → links → ground labels
 *   solids  boxes / cylinders / upright decals, depth-sorted
 *   overlay screen labels, link labels
 */
import type { Placed, Placement } from "../layout/place.ts";
import type { RoutedLink } from "../layout/route.ts";
import { luminance, saturate, shade } from "../resolve/color.ts";
import type { IconPackInfo, LoadedIcon } from "../resolve/icons.ts";
import type { GroupModel, IconUse, Model, ResourceModel, Vec2 } from "../resolve/resolve.ts";
import { textWidth } from "../text/measure.ts";
import { depthOrder } from "./depth.ts";
import {
  faceMatrix,
  groundMatrix,
  type Matrix,
  type Pt,
  project,
  projectVec,
  type Rect,
  rotatePoint,
  rotateRect,
  S,
} from "./iso.ts";
import {
  boxesHit,
  GROUP_LABEL,
  labelCandidates,
  polygonHitsBox,
  type ScreenBox,
} from "./labels.ts";
import { noteItems } from "./notes.ts";
import { resolveTheme, type Theme } from "./theme.ts";

export type Prim =
  | {
      kind: "path";
      d: string;
      fill: string;
      stroke?: string;
      strokeWidth?: number;
      dash?: string;
      opacity?: number;
      fillOpacity?: number;
    }
  | {
      kind: "text";
      x: number;
      y: number;
      text: string;
      size: number;
      fill: string;
      anchor: "start" | "middle" | "end";
      weight?: number;
      matrix?: Matrix;
      halo?: string;
    }
  | { kind: "icon"; symbol: string; matrix: Matrix; color: string; opacity: number };

export type Layer = "floor" | "solids" | "overlay";

export interface SceneItem {
  /** node or link id, for hit-testing (`data-id`) */
  id?: string;
  role: "grid" | "group" | "resource" | "link" | "label" | "note";
  layer: Layer;
  prims: Prim[];
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Scene {
  title: string | undefined;
  theme: Theme;
  items: SceneItem[];
  symbols: Map<string, LoadedIcon>;
  /** attributions for the icon packs used */
  credits: IconPackInfo[];
  bounds: Bounds;
}

const pathOf = (pts: readonly Pt[], close = true) =>
  `M${pts.map(([x, y]) => `${x} ${y}`).join(" L")}${close ? " Z" : ""}`;

export function buildScene(
  input: Model,
  placement: Placement,
  routes: readonly RoutedLink[],
): Scene {
  const theme = resolveTheme(input.settings.theme);
  const inked = withThemeInk(input, theme);
  const model = theme.saturation === 1 ? inked : desaturated(inked, theme.saturation);
  const rot = model.settings.rotation;
  const bounds: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const grow = ([x, y]: Pt) => {
    bounds.minX = Math.min(bounds.minX, x);
    bounds.maxX = Math.max(bounds.maxX, x);
    bounds.minY = Math.min(bounds.minY, y);
    bounds.maxY = Math.max(bounds.maxY, y);
  };
  /** project + track bounds */
  const P = (x: number, y: number, z = 0): Pt => {
    const p = project(x, y, z);
    grow(p);
    return p;
  };
  const growText = (
    x: number,
    y: number,
    text: string,
    size: number,
    anchor: "start" | "middle" | "end",
    weight = 400,
  ) => {
    const w = textWidth(text, size, weight);
    const x0 = anchor === "start" ? x : anchor === "middle" ? x - w / 2 : x - w;
    grow([x0 - 4, y - size]);
    grow([x0 + w + 4, y + size * 0.35]);
  };

  const view = (p: Placed): Rect =>
    rotateRect({ x: p.abs[0], y: p.abs[1], w: p.size[0], d: p.size[1] }, rot);
  const items: SceneItem[] = [];

  // ---- canvas + grid (world coordinates, then rotated) ------------------------------
  const canvas = canvasRect(model, placement);
  if (model.settings.grid !== "none") {
    const prims: Prim[] = [];
    const corner = (x: number, y: number) => {
      const [vx, vy] = rotatePoint([x, y], rot);
      return P(vx, vy);
    };
    const c = canvas;
    prims.push({
      kind: "path",
      d: pathOf([
        corner(c.x, c.y),
        corner(c.x + c.w, c.y),
        corner(c.x + c.w, c.y + c.d),
        corner(c.x, c.y + c.d),
      ]),
      fill: theme.paper,
    });
    const minor: string[] = [];
    const major: string[] = [];
    const technical = model.settings.grid === "technical";
    for (let x = c.x; x <= c.x + c.w; x++) {
      const seg = `M${corner(x, c.y).join(" ")} L${corner(x, c.y + c.d).join(" ")}`;
      (technical && x % 5 === 0 ? major : minor).push(seg);
    }
    for (let y = c.y; y <= c.y + c.d; y++) {
      const seg = `M${corner(c.x, y).join(" ")} L${corner(c.x + c.w, y).join(" ")}`;
      (technical && y % 5 === 0 ? major : minor).push(seg);
    }
    prims.push({
      kind: "path",
      d: minor.join(" "),
      fill: "none",
      stroke: theme.gridMinor,
      strokeWidth: 1,
    });
    if (major.length)
      prims.push({
        kind: "path",
        d: major.join(" "),
        fill: "none",
        stroke: theme.gridMajor,
        strokeWidth: 1.25,
      });
    items.push({ role: "grid", layer: "floor", prims });
  }

  // ---- groups (outer → inner) ----------------------------------------------------------
  const depthOf = (id: string): number => {
    const p = placement.get(id);
    return p?.parent ? 1 + depthOf(p.parent) : 0;
  };
  const groups = [...model.groups].sort((a, b) => depthOf(a.id) - depthOf(b.id));
  const groupLabelPolys: Pt[][] = [];
  for (const g of groups) {
    const p = placement.get(g.id);
    if (!p) continue;
    const v = view(p);
    items.push(groupItem(g, v, theme, P));
    const m = groupLabelMatrix(v);
    const w = textWidth(g.label, GROUP_LABEL.size, GROUP_LABEL.weight);
    const hgt = GROUP_LABEL.size;
    groupLabelPolys.push(
      (
        [
          [0, 0.3 * hgt],
          [w, 0.3 * hgt],
          [w, -hgt],
          [0, -hgt],
        ] as const
      ).map(([u, vv]) => [m[0] * u + m[2] * vv + m[4], m[1] * u + m[3] * vv + m[5]] as Pt),
    );
  }

  // ---- planes (floor) -------------------------------------------------------------------
  const resources = model.resources.filter((r) => placement.has(r.id));
  for (const r of resources.filter((r) => r.shape === "plane")) {
    const v = view(placement.get(r.id) as Placed);
    const prims: Prim[] = [
      {
        kind: "path",
        d: pathOf([P(v.x, v.y), P(v.x + v.w, v.y), P(v.x + v.w, v.y + v.d), P(v.x, v.y + v.d)]),
        fill: r.color,
        fillOpacity: 0.35,
        stroke: shade(r.color, -0.2),
        strokeWidth: 1,
      },
      ...faceIcons(r, v, 0),
    ];
    items.push({ id: r.id, role: "resource", layer: "floor", prims });
  }

  // ---- links (floor) + their labels (overlay) ---------------------------------------
  const linkLabels: SceneItem[] = [];
  const pendingLabels: { id: string; label: string; sp: Pt[] }[] = [];
  for (const { link, points } of routes) {
    const vp = points; // already in the view frame
    const sp = vp.map(([x, y]) => P(x, y));
    const color = link.color ?? theme.link;
    const prims: Prim[] = [
      {
        kind: "path",
        d: pathOf(sp, false),
        fill: "none",
        stroke: color,
        strokeWidth: 2,
        ...(link.style === "dashed"
          ? { dash: "8 6" }
          : link.style === "dotted"
            ? { dash: "2 5" }
            : {}),
      },
    ];
    if (link.arrow === "end" || link.arrow === "both") prims.push(arrowHead(vp, color, P));
    if (link.arrow === "start" || link.arrow === "both")
      prims.push(arrowHead([...vp].reverse(), color, P));
    items.push({ id: link.id, role: "link", layer: "floor", prims });
    if (link.label) pendingLabels.push({ id: link.id, label: link.label, sp });
  }

  // ---- solids (depth-sorted) ------------------------------------------------------------
  const solids = resources.filter((r) => r.shape !== "plane");
  const rects = solids.map((r) => view(placement.get(r.id) as Placed));
  const order = depthOrder(rects.map((v, i) => ({ ...v, h: (solids[i] as ResourceModel).height })));
  const labels: SceneItem[] = [];
  /** screen polygons link labels must avoid */
  const obstacles: Pt[][] = [...groupLabelPolys];
  const taken: ScreenBox[] = [];
  for (const i of order) {
    const r = solids[i] as ResourceModel;
    const v = rects[i] as Rect;
    const prims =
      r.shape === "cylinder"
        ? cylinder(r, v, theme, P)
        : r.shape === "decal"
          ? decal(r, v, P)
          : box(r, v, theme, P);
    items.push({ id: r.id, role: "resource", layer: "solids", prims });
    const { x, y, w, d } = v;
    const h = r.height;
    obstacles.push([
      project(x, y, h),
      project(x + w, y, h),
      project(x + w, y),
      project(x + w, y + d),
      project(x, y + d),
      project(x, y + d, h),
    ]);
  }

  // ---- resource labels ------------------------------------------------------------------
  for (const r of resources) {
    if (!r.label) continue;
    const v = view(placement.get(r.id) as Placed);
    if (r.labelPlane === "ground") {
      const size = r.labelSize ?? 12;
      const { m, y } = groundLabelFrame(v, r.shape === "plane", r.height, r.labelSide, size);
      growGroundText(m, r.label, size, y, grow);
      items.push({
        id: r.id,
        role: "label",
        layer: "floor",
        prims: [
          {
            kind: "text",
            x: 0,
            y,
            text: r.label,
            size,
            fill: theme.text,
            anchor: "middle",
            matrix: m,
          },
        ],
      });
    } else {
      const size = r.labelSize ?? 13;
      const { x: lx, y: ly, anchor } = screenLabelSpot(v, r.height, r.labelSide, size);
      growText(lx, ly, r.label, size, anchor, 500);
      taken.push(textBox(lx, ly, r.label, size, 500, anchor));
      labels.push({
        id: r.id,
        role: "label",
        layer: "overlay",
        prims: [
          {
            kind: "text",
            x: lx,
            y: ly,
            text: r.label,
            size,
            fill: theme.text,
            anchor,
            weight: 500,
            halo: theme.halo,
          },
        ],
      });
    }
  }
  // ---- link labels: first candidate position that collides with nothing --------------
  for (const { id, label, sp } of pendingLabels) {
    const candidates = labelCandidates(sp);
    const fits = ([x, y]: Pt) => {
      const b = textBox(x, y - 6, label, 12);
      const roomy = { x0: b.x0 - 6, x1: b.x1 + 6, y0: b.y0 - 2, y1: b.y1 + 2 };
      return !taken.some((t) => boxesHit(t, roomy)) && !obstacles.some((o) => polygonHitsBox(o, b));
    };
    const [mx, my] = candidates.find(fits) ?? (candidates[0] as Pt);
    taken.push(textBox(mx, my - 6, label, 12));
    growText(mx, my - 6, label, 12, "middle");
    linkLabels.push({
      id,
      role: "label",
      layer: "overlay",
      prims: [
        {
          kind: "text",
          x: mx,
          y: my - 6,
          text: label,
          size: 12,
          fill: theme.mutedText,
          anchor: "middle",
          halo: theme.halo,
        },
      ],
    });
  }
  items.push(...labels, ...linkLabels);

  // ---- notes: markers on their targets, and a panel outside the diagram ------------------
  if (model.notes) {
    const anchors = new Map<string, Pt>();
    for (const r of model.resources) {
      const p = placement.get(r.id);
      if (!p) continue;
      const v = view(p);
      // above the top (back) corner of the solid, so the marker doesn't cover its icon
      const [x, y] = project(v.x, v.y, r.shape === "plane" ? 0 : Math.max(0, r.height));
      anchors.set(r.id, [x, y - 14]);
    }
    for (const g of model.groups) {
      const p = placement.get(g.id);
      if (!p) continue;
      const v = view(p);
      anchors.set(g.id, project(v.x, v.y));
    }
    for (const { link, points } of routes)
      anchors.set(link.id, midpoint(points.map(([x, y]) => project(x, y))));
    items.push(...noteItems(model.notes, anchors, { ...bounds }, theme, grow));
  }

  const layerRank: Record<Layer, number> = { floor: 0, solids: 1, overlay: 2 };
  // Stable sort keeps the order within each layer.
  const ordered = items
    .map((it, i) => ({ it, i }))
    .sort((a, b) => layerRank[a.it.layer] - layerRank[b.it.layer] || a.i - b.i);

  return {
    title: model.title,
    theme,
    items: ordered.map((o) => o.it),
    symbols: model.icons,
    credits: model.credits,
    bounds,
  };
}

// ---------------------------------------------------------------------------------------

/** Icons whose colour is left to the theme (see IconUse.themeInk) take its text colour. */
function withThemeInk(model: Model, theme: Theme): Model {
  if (!model.resources.some((r) => r.icons.some((i) => i.themeInk))) return model;
  return {
    ...model,
    resources: model.resources.map((r) => ({
      ...r,
      icons: r.icons.map((i) => (i.themeInk ? { ...i, color: theme.text } : i)),
    })),
  };
}

/** The model with every resource, group, link and icon colour moved towards grey. */
function desaturated(model: Model, s: number): Model {
  const c = (color: string) => saturate(color, s);
  return {
    ...model,
    resources: model.resources.map((r) => ({
      ...r,
      color: c(r.color),
      icons: r.icons.map((i) => ({ ...i, color: c(i.color) })),
    })),
    groups: model.groups.map((g) => ({ ...g, color: c(g.color) })),
    links: model.links.map((l) => (l.color ? { ...l, color: c(l.color) } : l)),
  };
}

/** The point halfway along a polyline. */
function midpoint(pts: readonly Pt[]): Pt {
  const lens = pts
    .slice(1)
    .map((p, i) => Math.hypot(p[0] - (pts[i] as Pt)[0], p[1] - (pts[i] as Pt)[1]));
  let left = lens.reduce((a, b) => a + b, 0) / 2;
  for (let i = 0; i < lens.length; i++) {
    const len = lens[i] as number;
    if (left <= len && len > 0) {
      const a = pts[i] as Pt;
      const b = pts[i + 1] as Pt;
      return [a[0] + ((b[0] - a[0]) * left) / len, a[1] + ((b[1] - a[1]) * left) / len];
    }
    left -= len;
  }
  return pts[0] ?? [0, 0];
}

function canvasRect(model: Model, placement: Placement): Rect {
  const c = model.settings.canvas;
  if (c.size) {
    const at = c.at ?? [0, 0];
    return { x: at[0], y: at[1], w: c.size[0], d: c.size[1] };
  }
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of placement.values()) {
    x0 = Math.min(x0, p.abs[0]);
    y0 = Math.min(y0, p.abs[1]);
    x1 = Math.max(x1, p.abs[0] + p.size[0]);
    y1 = Math.max(y1, p.abs[1] + p.size[1]);
  }
  if (!Number.isFinite(x0)) {
    x0 = 0;
    y0 = 0;
    x1 = 10;
    y1 = 10;
  }
  const pad = c.padding;
  const ax = Math.floor(x0 - pad);
  const ay = Math.floor(y0 - pad);
  return { x: ax, y: ay, w: Math.ceil(x1 + pad) - ax, d: Math.ceil(y1 + pad) - ay };
}

type ProjectFn = (x: number, y: number, z?: number) => Pt;

function groupItem(g: GroupModel, v: Rect, theme: Theme, P: ProjectFn): SceneItem {
  const outline = [P(v.x, v.y), P(v.x + v.w, v.y), P(v.x + v.w, v.y + v.d), P(v.x, v.y + v.d)];
  // Front-left edge: nothing inside the group can stand in front of it.
  const m = groupLabelMatrix(v);
  return {
    id: g.id,
    role: "group",
    layer: "floor",
    prims: [
      {
        kind: "path",
        d: pathOf(outline),
        fill: g.color,
        fillOpacity: theme.groupFillOpacity,
        stroke: g.color,
        strokeWidth: g.style === "region" ? 1.5 : 1.25,
        ...(g.style === "region" ? { dash: "10 6" } : {}),
      },
      {
        kind: "text",
        x: 0,
        y: 0,
        text: g.label,
        size: GROUP_LABEL.size,
        weight: GROUP_LABEL.weight,
        // darker than the outline on light paper, lighter on dark paper
        fill: shade(g.color, luminance(theme.paper) < 0.3 ? 0.45 : -0.25),
        anchor: "start",
        matrix: m,
      },
    ],
  };
}

const groupLabelMatrix = (v: Rect): Matrix =>
  groundMatrix(v.x + GROUP_LABEL.inset, v.y + v.d - GROUP_LABEL.baseline);

/** Screen box of a text label with baseline at y. */
function textBox(
  x: number,
  y: number,
  text: string,
  size: number,
  weight = 400,
  anchor: "start" | "middle" | "end" = "middle",
): ScreenBox {
  const w = textWidth(text, size, weight);
  const x0 = anchor === "start" ? x : anchor === "middle" ? x - w / 2 : x - w;
  return { x0: x0 - 3, x1: x0 + w + 3, y0: y - size, y1: y + size * 0.35 };
}

type LabelSide = NonNullable<ResourceModel["labelSide"]>;
/** Gap between a label and the footprint edge it sits on, in px. */
const LABEL_GAP = 5;
const ASCENT = 0.75;
const DESCENT = 0.25;

/**
 * Ground label frame for a footprint side (view frame): a matrix whose local origin is the
 * middle of that edge, with u along the edge in reading direction (up the screen to the
 * right) and v the glyphs' "down" on the floor, plus the baseline offset along v.
 * Text sits outside the edge, or inside it for a plane. Behind a solid it moves out until
 * it clears the solid's top edge on screen (one cell out per cell of height), so it isn't hidden.
 */
function groundLabelFrame(
  r: Rect,
  plane: boolean,
  height: number,
  side: LabelSide | undefined,
  size: number,
): { m: Matrix; y: number } {
  const s = side ?? (plane ? "back-right" : "left");
  const { x, y, w, d } = r;
  // origin (grid), text direction u and glyph-down v as grid unit vectors
  const [o, u, v]: [Pt, Pt, Pt] =
    s === "left"
      ? [
          [x + w / 2, y + d],
          [1, 0],
          [0, 1],
        ]
      : s === "back-right"
        ? [
            [x + w / 2, y],
            [1, 0],
            [0, 1],
          ]
        : s === "right"
          ? [
              [x + w, y + d / 2],
              [0, -1],
              [1, 0],
            ]
          : [
              [x, y + d / 2],
              [0, -1],
              [1, 0],
            ];
  // v points away from the footprint on the front sides, into it on the back ones
  const vOut = s === "left" || s === "right";
  const onPositiveV = vOut !== plane;
  const gap = LABEL_GAP + (plane || vOut ? 0 : height * S);
  const baseline = onPositiveV ? gap + ASCENT * size : -(gap + DESCENT * size);
  const [a, b] = projectVec(u[0] / S, u[1] / S);
  const [c, dd] = projectVec(v[0] / S, v[1] / S);
  const [e, f] = project(o[0], o[1]);
  return { m: [a, b, c, dd, e, f], y: baseline };
}

/**
 * Upright label position: centred below the footprint by default, or beside the middle of
 * one of its edges (the front edges at ground level, the back ones at the top), pushed out.
 */
function screenLabelSpot(
  r: Rect,
  h: number,
  side: LabelSide | undefined,
  size: number,
): { x: number; y: number; anchor: "start" | "end" | "middle" } {
  const { x, y, w, d } = r;
  if (!side) {
    return {
      x: project(x + w / 2, y + d / 2)[0],
      y: project(x + w, y + d)[1] + size + 3,
      anchor: "middle",
    };
  }
  const out = 0.35; // cells
  const [gx, gy, gz, anchor]: [number, number, number, "start" | "end"] =
    side === "left"
      ? [x + w / 2, y + d + out, 0, "end"]
      : side === "right"
        ? [x + w + out, y + d / 2, 0, "start"]
        : side === "back-left"
          ? [x - out, y + d / 2, h, "end"]
          : [x + w / 2, y - out, h, "start"];
  const [sx, sy] = project(gx, gy, gz);
  return { x: sx, y: sy + size * 0.35, anchor };
}

function growGroundText(m: Matrix, text: string, size: number, y: number, grow: (p: Pt) => void) {
  const w = textWidth(text, size);
  for (const [u, v] of [
    [-w / 2, y - size],
    [w / 2, y - size],
    [-w / 2, y + size * 0.35],
    [w / 2, y + size * 0.35],
  ] as const)
    grow([m[0] * u + m[2] * v + m[4], m[1] * u + m[3] * v + m[5]]);
}

function arrowHead(vp: readonly Vec2[], color: string, P: ProjectFn): Prim {
  const end = vp.at(-1) as Vec2;
  const prev = vp.at(-2) as Vec2;
  const dx = end[0] - prev[0];
  const dy = end[1] - prev[1];
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const L = 0.45;
  const W = 0.22;
  const bx = end[0] - ux * L;
  const by = end[1] - uy * L;
  return {
    kind: "path",
    d: pathOf([P(end[0], end[1]), P(bx - uy * W, by + ux * W), P(bx + uy * W, by - ux * W)]),
    fill: color,
  };
}

function box(r: ResourceModel, v: Rect, theme: Theme, P: ProjectFn): Prim[] {
  const { x, y, w, d } = v;
  const h = r.height;
  const x1 = x + w;
  const y1 = y + d;
  const edge = shade(r.color, theme.edge);
  const face = (pts: Pt[], fill: string): Prim => ({
    kind: "path",
    d: pathOf(pts),
    fill,
    stroke: edge,
    strokeWidth: 1,
  });
  return [
    face([P(x, y1, 0), P(x1, y1, 0), P(x1, y1, h), P(x, y1, h)], r.color), // left (y = y1)
    face([P(x1, y, 0), P(x1, y1, 0), P(x1, y1, h), P(x1, y, h)], shade(r.color, -0.22)), // right (x = x1)
    face([P(x, y, h), P(x1, y, h), P(x1, y1, h), P(x, y1, h)], shade(r.color, 0.25)), // top
    ...faceIcons(r, v, h),
  ];
}

/** Icons projected onto box/plane faces. */
function faceIcons(r: ResourceModel, v: Rect, h: number): Prim[] {
  const out: Prim[] = [];
  const { x, y, w, d } = v;
  const cx = x + w / 2;
  const cy = y + d / 2;
  for (const icon of r.icons) {
    const faces = new Set(icon.faces.includes("all") ? ["top", "left", "right"] : icon.faces);
    if (faces.has("top")) {
      const s = Math.min(w, d) * icon.size;
      out.push(use(icon, faceMatrix([cx - s / 2, cy - s / 2, h], [s, 0, 0], [0, s, 0])));
    }
    if (h > 0 && faces.has("left")) {
      const s = Math.min(w, h) * icon.size;
      out.push(use(icon, faceMatrix([cx - s / 2, y + d, h / 2 + s / 2], [s, 0, 0], [0, 0, -s])));
    }
    if (h > 0 && faces.has("right")) {
      const s = Math.min(d, h) * icon.size;
      out.push(use(icon, faceMatrix([x + w, cy + s / 2, h / 2 + s / 2], [0, -s, 0], [0, 0, -s])));
    }
  }
  return out;
}

const use = (icon: IconUse, matrix: Matrix): Prim => ({
  kind: "icon",
  symbol: icon.symbol,
  matrix,
  color: icon.color,
  opacity: icon.opacity,
});

function cylinder(r: ResourceModel, v: Rect, theme: Theme, P: ProjectFn): Prim[] {
  const cx = v.x + v.w / 2;
  const cy = v.y + v.d / 2;
  const rad = Math.min(v.w, v.d) / 2;
  const h = r.height;
  // A ground circle of radius rad projects to an axis-aligned ellipse.
  const rx = Math.SQRT2 * rad * Math.cos(Math.PI / 6) * S;
  const ry = Math.SQRT2 * rad * 0.5 * S;
  const [px, pBot] = project(cx, cy, 0);
  const pTop = project(cx, cy, h)[1];
  for (const p of [
    [px - rx, pTop - ry],
    [px + rx, pBot + ry],
  ] as Pt[])
    P(...unproject(p));
  const edge = shade(r.color, theme.edge);
  const side = `M${px - rx} ${pTop} L${px - rx} ${pBot} A${rx} ${ry} 0 0 0 ${px + rx} ${pBot} L${px + rx} ${pTop} Z`;
  const shadeRight = `M${px} ${pTop + ry} L${px} ${pBot + ry} A${rx} ${ry} 0 0 0 ${px + rx} ${pBot} L${px + rx} ${pTop} A${rx} ${ry} 0 0 1 ${px} ${pTop + ry} Z`;
  const top = `M${px - rx} ${pTop} A${rx} ${ry} 0 1 0 ${px + rx} ${pTop} A${rx} ${ry} 0 1 0 ${px - rx} ${pTop} Z`;
  const prims: Prim[] = [
    { kind: "path", d: side, fill: r.color, stroke: edge, strokeWidth: 1 },
    { kind: "path", d: shadeRight, fill: shade(r.color, -0.22) },
    { kind: "path", d: side, fill: "none", stroke: edge, strokeWidth: 1 },
    { kind: "path", d: top, fill: shade(r.color, 0.25), stroke: edge, strokeWidth: 1 },
  ];
  for (const icon of r.icons) {
    if (!icon.faces.includes("top") && !icon.faces.includes("all")) continue;
    const s = rad * Math.SQRT2 * icon.size;
    prims.push(use(icon, faceMatrix([cx - s / 2, cy - s / 2, h], [s, 0, 0], [0, s, 0])));
  }
  return prims;
}

/** Screen point → a grid point on z=0 with that projection (used only for bounds tracking). */
function unproject([sx, sy]: Pt): [number, number, number] {
  const a = sx / (Math.cos(Math.PI / 6) * S);
  const b = sy / (0.5 * S);
  return [(a + b) / 2, (b - a) / 2, 0];
}

function decal(r: ResourceModel, v: Rect, P: ProjectFn): Prim[] {
  const cx = v.x + v.w / 2;
  const cy = v.y + v.d / 2;
  const [px, py] = project(cx, cy, 0);
  const rad = Math.min(v.w, v.d) / 2;
  const rx = Math.SQRT2 * rad * Math.cos(Math.PI / 6) * S * 0.7;
  const ry = Math.SQRT2 * rad * 0.5 * S * 0.7;
  const prims: Prim[] = [
    {
      kind: "path",
      d: `M${px - rx} ${py} A${rx} ${ry} 0 1 0 ${px + rx} ${py} A${rx} ${ry} 0 1 0 ${px - rx} ${py} Z`,
      fill: "#000000",
      opacity: 0.12,
    },
  ];
  for (const icon of r.icons) {
    const size = Math.max(v.w, v.d) * S * icon.size * 1.1;
    const top = py - size - ry * 0.3;
    P(...unproject([px - size / 2, top]));
    P(...unproject([px + size / 2, py]));
    prims.push(use(icon, [size, 0, 0, size, px - size / 2, top]));
  }
  return prims;
}
