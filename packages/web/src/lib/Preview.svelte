<script lang="ts">
/**
 * Interactive preview (PLAN.md §7).
 * - Drag a resource (or a group by its label / once selected) to move it; the drop is
 *   written back to the YAML as one undoable edit. Alt-drag keeps the current group.
 * - Drag a selected item's link handle (or Shift-drag any item) onto another to add a link.
 * - Click a link to select it. Drag its line to add a joint (a `via` waypoint), drag a joint
 *   to move it, double-click a joint to remove it.
 * - Click selects (synced with the editor). Arrows nudge the selection; Esc deselects.
 * - Drag the background, Space+drag, middle-drag or wheel to pan; Ctrl/⌘+wheel or pinch zooms.
 * - Guides: an axes compass (+x, +y and the layout flow) and a readout of the cell under the
 *   pointer, with its `at` inside the group it falls in.
 */
import {
  type EditOp,
  footprintPolygon,
  type LayoutInfo,
  type LinkInfo,
  type NodeInfo,
  type Pt,
  screenToWorld,
  type Vec2,
  worldToScreen,
  worldVecToScreen,
} from "@isodiagrammer/core";
import { onDestroy, onMount } from "svelte";
import {
  computeDrop,
  computeLink,
  computeResize,
  type DropCandidate,
  type LinkCandidate,
  nudgeDelta,
  type ResizeCandidate,
  viaInsertIndex,
  withDescendants,
  withVia,
} from "./drag.ts";
import { cellInfo, compass, fmtVec } from "./guides.ts";
import { ICON_DRAG_TYPE } from "./packs.ts";
import { fit, panBy, svgSize, type View, zoomAt } from "./panzoom.ts";

interface Props {
  svg: string | undefined;
  /** true when `svg` is an older render because the current text has errors */
  stale: boolean;
  /** bump to request fit-to-content */
  fitRequest: number;
  /** bumps on every compile result (even if the SVG is unchanged) */
  renderKey: number;
  layout: LayoutInfo | undefined;
  selected: string | undefined;
  onselect: (id: string | undefined) => void;
  onedit: (op: EditOp) => void;
  onundo: () => void;
  onredo: () => void;
  /** an icon from the picker was dropped on a resource (payload: the picker's drag data) */
  onicondrop?: (id: string, payload: string) => void;
  /** which canvas guides are shown */
  guides?: Guides;
  onguides?: (g: Guides) => void;
}
export interface Guides {
  compass: boolean;
  coords: boolean;
}
const {
  svg,
  stale,
  fitRequest,
  renderKey,
  layout,
  selected,
  onselect,
  onedit,
  onundo,
  onredo,
  onicondrop,
  guides = { compass: true, coords: true },
  onguides,
}: Props = $props();

let container: HTMLDivElement;
let content = $state<HTMLDivElement>();
let view = $state<View>({ x: 0, y: 0, k: 1 });
let vw = 0;
let vh = 0;
let lastFit = -1;

const size = $derived(svg ? svgSize(svg) : { w: 0, h: 0 });
const viewBox = $derived(svg ? (/<svg\b[^>]*\sviewBox="([^"]+)"/.exec(svg)?.[1] ?? "") : "");
const interactive = $derived(!stale && layout !== undefined);
const nodes = $derived(new Map((layout?.nodes ?? []).map((n) => [n.id, n])));
const rotation = $derived(layout?.rotation ?? 0);
const selectedNode = $derived(selected ? nodes.get(selected) : undefined);
const selectedLink = $derived(
  selected && !selectedNode ? layout?.links.find((l) => l.id === selected) : undefined,
);

function doFit() {
  view = fit(size.w, size.h, vw, vh);
}

$effect(() => {
  if (svg && fitRequest !== lastFit && vw > 0) {
    lastFit = fitRequest;
    doFit();
  }
});

let ro: ResizeObserver | undefined;
onMount(() => {
  ro = new ResizeObserver(([entry]) => {
    if (!entry) return;
    vw = entry.contentRect.width;
    vh = entry.contentRect.height;
    if (svg && lastFit !== fitRequest) {
      lastFit = fitRequest;
      doFit();
    }
  });
  ro.observe(container);
});
onDestroy(() => ro?.disconnect());

// ---- selection highlight & cleanup after each render -----------------------------------
$effect(() => {
  void renderKey;
  void svg;
  const root = content;
  if (!root) return;
  clearTransforms();
  for (const el of root.querySelectorAll(".selected")) el.classList.remove("selected");
  if (selected) {
    for (const el of root.querySelectorAll(`[data-id="${CSS.escape(selected)}"]`))
      el.classList.add("selected");
  }
});

// Links are thin: give each a wider, invisible stroke to click (inside its own group, so it
// stays under the solids drawn over it).
$effect(() => {
  void renderKey;
  void svg;
  const root = content;
  if (!root) return;
  for (const g of root.querySelectorAll("g.link[data-id]")) {
    const line = g.querySelector("path");
    if (!line || g.querySelector(".hit")) continue;
    const hit = line.cloneNode() as SVGPathElement;
    hit.removeAttribute("stroke-dasharray");
    hit.setAttribute("class", "hit");
    hit.setAttribute("stroke", "transparent");
    hit.setAttribute("stroke-width", "12");
    g.append(hit);
  }
});

// ---- link targets while drawing a link ---------------------------------------------------
$effect(() => {
  void renderKey;
  const root = content;
  if (!root) return;
  for (const el of root.querySelectorAll(".link-target, .link-refused"))
    el.classList.remove("link-target", "link-refused");
  const c = linkCandidate;
  if (c?.to)
    for (const el of root.querySelectorAll(`[data-id="${CSS.escape(c.to)}"]`))
      el.classList.add(c.valid ? "link-target" : "link-refused");
});

// ---- icons dropped from the picker ------------------------------------------------------
let dropId = $state<string | undefined>();

$effect(() => {
  void renderKey;
  const root = content;
  if (!root) return;
  for (const el of root.querySelectorAll(".icon-drop")) el.classList.remove("icon-drop");
  if (dropId)
    for (const el of root.querySelectorAll(`g.resource[data-id="${CSS.escape(dropId)}"]`))
      el.classList.add("icon-drop");
});

/** The resource under a drag, if the drag carries a picker icon. */
function iconDropTarget(e: DragEvent): string | undefined {
  if (!onicondrop || !e.dataTransfer?.types.includes(ICON_DRAG_TYPE)) return undefined;
  const id = ((e.target as Element).closest("[data-id]") as HTMLElement | null)?.dataset.id;
  return id && layout?.nodes.some((n) => n.id === id && n.kind === "resource") ? id : undefined;
}

function ondragover(e: DragEvent) {
  if (!e.dataTransfer?.types.includes(ICON_DRAG_TYPE)) return;
  e.preventDefault();
  dropId = iconDropTarget(e);
  e.dataTransfer.dropEffect = dropId ? "copy" : "none";
}

function ondrop(e: DragEvent) {
  const id = iconDropTarget(e);
  dropId = undefined;
  if (!id) return;
  e.preventDefault();
  onicondrop?.(id, e.dataTransfer?.getData(ICON_DRAG_TYPE) ?? "");
}

// ---- geometry helpers -------------------------------------------------------------------
const local = (e: { clientX: number; clientY: number }) => {
  const r = container.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
};

/** Pointer → the diagram's SVG user units, via the SVG's own transform. */
function toUser(e: { clientX: number; clientY: number }): Pt | undefined {
  const svgEl = content?.querySelector<SVGSVGElement>(":scope > svg:not(.overlay)");
  const ctm = svgEl?.getScreenCTM();
  if (!ctm) return undefined;
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
  return [p.x, p.y];
}

/** Pointer → world grid coordinates on the ground. */
function toWorld(e: { clientX: number; clientY: number }): Vec2 | undefined {
  const p = toUser(e);
  return p && screenToWorld(p[0], p[1], rotation);
}

/** The node drawn under the pointer (what a link would be drawn to). */
function nodeUnder(e: { clientX: number; clientY: number }): string | undefined {
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const id = (el?.closest("[data-id]") as HTMLElement | null)?.dataset.id;
  return id && nodes.has(id) ? id : undefined;
}

/** Where a link starts or ends on screen: the middle of a node's top. */
const anchorOf = (n: NodeInfo): Pt =>
  worldToScreen([n.abs[0] + n.size[0] / 2, n.abs[1] + n.size[1] / 2], rotation, n.height);

const cellCentre = ([x, y]: Vec2): Vec2 => [x + 0.5, y + 0.5];

const points = (pts: Pt[]) => pts.map(([x, y]) => `${x},${y}`).join(" ");

// ---- moving elements during a drag --------------------------------------------------------
let translated: Element[] = [];

function translate(ids: Set<string>, delta: Vec2) {
  if (!content) return;
  if (translated.length === 0) {
    translated = [...content.querySelectorAll("[data-id]")].filter((el) =>
      ids.has((el as HTMLElement).dataset.id ?? ""),
    );
  }
  const [dx, dy] = worldVecToScreen(delta, rotation);
  for (const el of translated) el.setAttribute("transform", `translate(${dx} ${dy})`);
}

function clearTransforms() {
  for (const el of translated) el.removeAttribute("transform");
  translated = [];
}

// ---- gestures -------------------------------------------------------------------------------
type Gesture =
  | { kind: "none" }
  | {
      kind: "pending";
      id: number;
      at: { x: number; y: number };
      /** world point under the pointer at press time: the drag's origin */
      world: Vec2 | undefined;
      node?: NodeInfo;
      draggable: boolean;
      resize: boolean;
      /** dragging draws a link from `node` */
      link?: boolean;
      /** dragging moves (or inserts) a joint of the selected link */
      joint?: { link: LinkInfo; index: number; insert: boolean };
      /** what a click selects when there's no node (a link) */
      select?: string;
    }
  | { kind: "pan"; id: number; last: { x: number; y: number } }
  | {
      kind: "drag";
      id: number;
      node: NodeInfo;
      start: Vec2;
      ids: Set<string>;
      candidate?: DropCandidate;
    }
  | { kind: "resize"; id: number; node: NodeInfo; candidate?: ResizeCandidate }
  | { kind: "link"; id: number; node: NodeInfo; pointer: Pt; candidate: LinkCandidate }
  | {
      kind: "joint";
      id: number;
      link: LinkInfo;
      index: number;
      insert: boolean;
      /** the link's via with the joint where the pointer is */
      via: Vec2[];
    };

let gesture = $state<Gesture>({ kind: "none" });
const pointers = new Map<number, { x: number; y: number }>();
let pinchDist = 0;
let spaceDown = false;

const dropCandidate = $derived(gesture.kind === "drag" ? gesture.candidate : undefined);
const resizeCandidate = $derived(gesture.kind === "resize" ? gesture.candidate : undefined);
const linkCandidate = $derived(gesture.kind === "link" ? gesture.candidate : undefined);
/** last click on a joint, for double-click (pointer capture retargets real dblclicks) */
let lastJointClick = { index: -1, time: 0 };

function onwheel(e: WheelEvent) {
  e.preventDefault();
  if (e.ctrlKey || e.metaKey) {
    const p = local(e);
    view = zoomAt(view, Math.exp(-e.deltaY * 0.0025), p.x, p.y);
  } else {
    view = panBy(view, -e.deltaX, -e.deltaY);
  }
}

function cancelGesture() {
  clearTransforms();
  gesture = { kind: "none" };
}

function onpointerdown(e: PointerEvent) {
  if (e.button !== 0 && e.button !== 1) return;
  const target = e.target as Element;
  // Don't capture presses on overlay controls, or their clicks never arrive.
  if (target.closest("button, .zoom, .selbar")) return;
  container.setPointerCapture(e.pointerId);
  container.focus({ preventScroll: true });
  const p = local(e);
  pointers.set(e.pointerId, p);

  if (pointers.size === 2) {
    cancelGesture();
    const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
    pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    return;
  }
  if (e.button === 1 || spaceDown || !interactive) {
    gesture = { kind: "pan", id: e.pointerId, last: p };
    return;
  }
  if (target.closest(".link-handle") && selectedNode) {
    gesture = {
      kind: "pending",
      id: e.pointerId,
      at: p,
      world: toWorld(e),
      node: selectedNode,
      draggable: true,
      resize: false,
      link: true,
    };
    return;
  }
  const joint = (target.closest(".joint") as SVGElement | null)?.dataset.joint;
  if (joint !== undefined && selectedLink) {
    gesture = {
      kind: "pending",
      id: e.pointerId,
      at: p,
      world: toWorld(e),
      draggable: false,
      resize: false,
      joint: { link: selectedLink, index: Number(joint), insert: false },
      select: selectedLink.id,
    };
    return;
  }
  if (target.closest(".resize-handle") && selectedNode) {
    gesture = {
      kind: "pending",
      id: e.pointerId,
      at: p,
      world: toWorld(e),
      node: selectedNode,
      draggable: true,
      resize: true,
    };
    return;
  }
  const hit = (target.closest("[data-id]") as HTMLElement | null)?.dataset.id;
  const node = hit ? nodes.get(hit) : undefined;
  const world = toWorld(e);
  if (!node && hit) {
    // A link: a click selects it; on the selected link, a drag adds a joint there.
    const link = layout?.links.find((l) => l.id === hit);
    const joint =
      link && link.id === selectedLink?.id && world
        ? { link, index: viaInsertIndex(link, world), insert: true }
        : undefined;
    gesture = {
      kind: "pending",
      id: e.pointerId,
      at: p,
      world,
      draggable: false,
      resize: false,
      ...(link ? { select: link.id } : {}),
      ...(joint ? { joint } : {}),
    };
    return;
  }
  const draggable =
    !!node && (node.kind === "resource" || target.tagName === "text" || selected === node.id);
  gesture = {
    kind: "pending",
    id: e.pointerId,
    at: p,
    world,
    ...(node ? { node } : {}),
    draggable: draggable || (!!node && e.shiftKey),
    resize: false,
    ...(node && e.shiftKey ? { link: true } : {}),
  };
}

function onpointermove(e: PointerEvent) {
  if (guides.coords && e.pointerType !== "touch") {
    const over = (e.target as Element).closest("button, .zoom, .selbar, .guides");
    hover = over ? undefined : toWorld(e);
  }
  const prev = pointers.get(e.pointerId);
  if (!prev) return;
  const p = local(e);
  pointers.set(e.pointerId, p);

  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchDist > 0) view = zoomAt(view, d / pinchDist, (a.x + b.x) / 2, (a.y + b.y) / 2);
    pinchDist = d;
    return;
  }

  const g = gesture;
  if (g.kind === "pending" && g.id === e.pointerId) {
    if (Math.hypot(p.x - g.at.x, p.y - g.at.y) < 4) return;
    const start = g.world;
    if (g.resize && g.node) gesture = { kind: "resize", id: g.id, node: g.node };
    else if (g.link && g.node && layout)
      gesture = {
        kind: "link",
        id: g.id,
        node: g.node,
        pointer: anchorOf(g.node),
        candidate: computeLink(layout, g.node.id, undefined),
      };
    else if (g.joint) gesture = { kind: "joint", id: g.id, ...g.joint, via: g.joint.link.via };
    else if (g.draggable && g.node && start && layout)
      gesture = {
        kind: "drag",
        id: g.id,
        node: g.node,
        start,
        ids: withDescendants(layout, g.node.id),
      };
    else gesture = { kind: "pan", id: g.id, last: g.at };
  }

  const cur = gesture;
  if (cur.kind === "pan" && cur.id === e.pointerId) {
    view = panBy(view, p.x - cur.last.x, p.y - cur.last.y);
    gesture = { ...cur, last: p };
  } else if (cur.kind === "drag" && cur.id === e.pointerId && layout) {
    const w = toWorld(e);
    if (!w) return;
    const delta: Vec2 = [Math.round(w[0] - cur.start[0]), Math.round(w[1] - cur.start[1])];
    const candidate = computeDrop(layout, cur.node.id, delta, { keepParent: e.altKey });
    translate(cur.ids, delta);
    gesture = { ...cur, ...(candidate ? { candidate } : {}) };
  } else if (cur.kind === "resize" && cur.id === e.pointerId && layout) {
    const w = toWorld(e);
    if (!w) return;
    const size: Vec2 = [
      Math.max(1, Math.round(w[0] - cur.node.abs[0])),
      Math.max(1, Math.round(w[1] - cur.node.abs[1])),
    ];
    const candidate = computeResize(layout, cur.node.id, size);
    gesture = { ...cur, ...(candidate ? { candidate } : {}) };
  } else if (cur.kind === "link" && cur.id === e.pointerId && layout) {
    const pointer = toUser(e);
    if (!pointer) return;
    gesture = { ...cur, pointer, candidate: computeLink(layout, cur.node.id, nodeUnder(e)) };
  } else if (cur.kind === "joint" && cur.id === e.pointerId) {
    const w = toWorld(e);
    if (!w) return;
    const cell: Vec2 = [Math.floor(w[0]), Math.floor(w[1])];
    gesture = { ...cur, via: withVia(cur.link, cur.index, cell, cur.insert) };
  }
}

function onpointerup(e: PointerEvent) {
  pointers.delete(e.pointerId);
  pinchDist = 0;
  const g = gesture;
  if ("id" in g && g.id !== e.pointerId) return;
  gesture = { kind: "none" };

  if (g.kind === "pending") {
    if (g.joint && !g.joint.insert && selectedLink) {
      // Double-click a joint to remove it.
      const now = performance.now();
      const i = g.joint.index;
      if (lastJointClick.index === i && now - lastJointClick.time < 450) {
        lastJointClick = { index: -1, time: 0 };
        onedit({
          kind: "setVia",
          link: selectedLink.index,
          via: selectedLink.via.filter((_, k) => k !== i),
        });
      } else lastJointClick = { index: i, time: now };
      return;
    }
    onselect(g.node?.id ?? g.select); // a click: select (or deselect on background)
  } else if (g.kind === "link") {
    const c = g.candidate;
    if (c.valid && c.to) {
      onselect(`${c.from}->${c.to}`);
      onedit({ kind: "addLink", from: c.from, to: c.to });
    }
  } else if (g.kind === "joint") {
    const same =
      !g.insert &&
      g.via.length === g.link.via.length &&
      g.via.every((v, i) => v[0] === g.link.via[i]?.[0] && v[1] === g.link.via[i]?.[1]);
    if (!same && (g.insert ? g.via.length > g.link.via.length : true))
      onedit({ kind: "setVia", link: g.link.index, via: g.via });
  } else if (g.kind === "drag") {
    const c = g.candidate;
    if (c?.valid && c.changed) {
      // Keep the elements where they were dropped until the new render replaces them.
      onselect(c.id);
      onedit({
        kind: "move",
        id: c.id,
        at: c.at,
        ...(c.reparented ? { parent: c.parent ?? null } : {}),
      });
    } else {
      clearTransforms();
    }
  } else if (g.kind === "resize") {
    const c = g.candidate;
    if (c?.valid && c.changed) onedit({ kind: "resize", id: c.id, size: c.size });
  }
}

function onpointercancel(e: PointerEvent) {
  pointers.delete(e.pointerId);
  cancelGesture();
}

const zoomBy = (f: number) => {
  view = zoomAt(view, f, vw / 2, vh / 2);
};

function onkeydown(e: KeyboardEvent) {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (mod && key === "z") {
    e.preventDefault();
    if (e.shiftKey) onredo();
    else onundo();
    return;
  }
  if (mod && key === "y") {
    e.preventDefault();
    onredo();
    return;
  }
  if (mod) return;
  if (e.key === " ") {
    spaceDown = true;
    e.preventDefault();
    return;
  }
  if (e.key === "Escape") {
    if (gesture.kind !== "none") cancelGesture();
    else onselect(undefined);
    return;
  }
  // Arrow keys nudge the selection by one cell; with nothing selected they pan.
  const nudge = nudgeDelta(e.key, rotation);
  if (nudge && selectedNode && interactive && layout) {
    e.preventDefault();
    const c = computeDrop(layout, selectedNode.id, nudge, { keepParent: true });
    if (c?.valid && c.changed) onedit({ kind: "move", id: c.id, at: c.at });
    return;
  }
  const step = e.shiftKey ? 120 : 40;
  const actions: Record<string, () => void> = {
    "+": () => zoomBy(1.25),
    "=": () => zoomBy(1.25),
    "-": () => zoomBy(0.8),
    0: doFit,
    ArrowLeft: () => (view = panBy(view, step, 0)),
    ArrowRight: () => (view = panBy(view, -step, 0)),
    ArrowUp: () => (view = panBy(view, 0, step)),
    ArrowDown: () => (view = panBy(view, 0, -step)),
  };
  const action = actions[e.key];
  if (action) {
    e.preventDefault();
    action();
  }
}

function onkeyup(e: KeyboardEvent) {
  if (e.key === " ") spaceDown = false;
}

// ---- guides ------------------------------------------------------------------------------
/** world point under the pointer while it hovers the canvas */
let hover = $state<Vec2>();
const axes = $derived(layout && guides.compass ? compass(rotation, layout.direction) : undefined);
const hoverInfo = $derived(
  guides.coords && hover && interactive ? cellInfo(layout, hover) : undefined,
);
const hoverCell = $derived(
  hoverInfo && gesture.kind === "none"
    ? footprintPolygon(hoverInfo.cell, [1, 1], rotation)
    : undefined,
);
const origin = $derived(guides.coords && interactive ? worldToScreen([0, 0], rotation) : undefined);
const toggleGuide = (k: keyof Guides) => onguides?.({ ...guides, [k]: !guides[k] });
/**
 * Compass drawing (an 88×54 box): the x and y axes from a common origin framing one floor
 * "cell", and the flow arrow through its middle.
 */
const compassDraw = $derived.by(() => {
  if (!axes) return undefined;
  const { x, y, flow } = axes;
  const R = 28;
  const C: Pt = [44, 27];
  const at = (o: Pt, v: Pt, k: number): Pt => [o[0] + v[0] * k, o[1] + v[1] * k];
  const o: Pt = [C[0] - ((x[0] + y[0]) * R) / 2, C[1] - ((x[1] + y[1]) * R) / 2];
  const ex = at(o, x, R);
  const ey = at(o, y, R);
  return {
    o,
    ex,
    ey,
    lx: at(o, x, R + 8),
    ly: at(o, y, R + 8),
    cell: points([o, ex, at(ex, y, R), ey]),
    f0: at(C, flow, -R * 0.42),
    f1: at(C, flow, R * 0.42),
  };
});

// ---- overlay shapes -----------------------------------------------------------------------
const ghost = $derived.by(() => {
  if (dropCandidate) {
    const n = nodes.get(dropCandidate.id);
    return n
      ? { pts: footprintPolygon(dropCandidate.abs, n.size, rotation), valid: dropCandidate.valid }
      : undefined;
  }
  if (resizeCandidate) {
    const n = nodes.get(resizeCandidate.id);
    return n
      ? {
          pts: footprintPolygon(n.abs, resizeCandidate.size, rotation),
          valid: resizeCandidate.valid,
        }
      : undefined;
  }
  return undefined;
});

const targetGroup = $derived.by(() => {
  if (!dropCandidate?.parent || !dropCandidate.reparented) return undefined;
  const g = nodes.get(dropCandidate.parent);
  return g ? footprintPolygon(g.abs, g.size, rotation) : undefined;
});

const handle = $derived.by(() => {
  if (!interactive || selectedNode?.kind !== "group" || gesture.kind === "drag") return undefined;
  const n = selectedNode;
  const size = resizeCandidate?.size ?? n.size;
  return worldToScreen([n.abs[0] + size[0], n.abs[1] + size[1]], rotation);
});

/** The selected node's link handle: just off the middle of its lower-right edge. */
const linkHandle = $derived.by(() => {
  if (!interactive || !selectedNode || gesture.kind === "drag" || gesture.kind === "resize")
    return undefined;
  const [, b, c] = footprintPolygon(selectedNode.abs, selectedNode.size, rotation) as [Pt, Pt, Pt];
  const off = 14 / view.k;
  return [(b[0] + c[0]) / 2 + off * 0.866, (b[1] + c[1]) / 2 + off * 0.5] as Pt;
});

/** The line being drawn while dragging out a link. */
const linkLine = $derived.by(() => {
  if (gesture.kind !== "link") return undefined;
  const to = gesture.candidate.to ? nodes.get(gesture.candidate.to) : undefined;
  return {
    from: anchorOf(gesture.node),
    to: to && gesture.candidate.valid ? anchorOf(to) : gesture.pointer,
    valid: gesture.candidate.valid,
  };
});

/** The selected link's joints, and while dragging one, a sketch of the new route. */
const joints = $derived.by(() => {
  if (!interactive || !selectedLink) return undefined;
  const via = gesture.kind === "joint" ? gesture.via : selectedLink.via;
  const at = via.map((v) => worldToScreen(cellCentre(v), rotation));
  const ends = selectedLink.points;
  const sketch =
    gesture.kind === "joint" && ends.length > 1
      ? [ends[0] as Vec2, ...via.map(cellCentre), ends.at(-1) as Vec2].map((p) =>
          worldToScreen(p, rotation),
        )
      : undefined;
  return { at, sketch };
});

const hint = $derived.by(() => {
  if (gesture.kind === "link") {
    const c = gesture.candidate;
    if (c.valid) return { text: `Link ${c.from} → ${c.to}`, valid: true };
    return { text: c.to ? `Can't link: ${c.reason}` : (c.reason ?? ""), valid: !c.to };
  }
  if (gesture.kind === "joint") {
    const v = gesture.via[gesture.index];
    return { text: `${gesture.insert ? "New joint" : "Joint"} at [${v?.join(", ")}]`, valid: true };
  }
  const c = dropCandidate ?? resizeCandidate;
  if (!c) return undefined;
  if (!c.valid) return { text: `Can't drop here: ${c.reason}`, valid: false };
  if (resizeCandidate)
    return {
      text: `Resize to ${resizeCandidate.size[0]} × ${resizeCandidate.size[1]}`,
      valid: true,
    };
  if (dropCandidate?.reparented)
    return {
      text: dropCandidate.parent
        ? `Move into “${dropCandidate.parent}”`
        : "Move out to the top level",
      valid: true,
    };
  return { text: `at [${dropCandidate?.at.join(", ")}]`, valid: true };
});
</script>

<svelte:window onblur={() => (spaceDown = false)} />

<!-- A focusable pan/zoom canvas with its own keyboard handling: role="application" is the
     correct ARIA role, but Svelte's a11y lint treats it as non-interactive. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  class="preview"
  class:stale
  class:interactive
  class:dragging={gesture.kind === "drag" || gesture.kind === "resize" || gesture.kind === "joint"}
  class:linking={gesture.kind === "link"}
  class:panning={gesture.kind === "pan"}
  bind:this={container}
  {onwheel}
  {onpointerdown}
  {onpointermove}
  {onpointerup}
  {onpointercancel}
  onpointerleave={() => (hover = undefined)}
  {onkeydown}
  {onkeyup}
  {ondragover}
  {ondrop}
  ondragleave={(e) => {
    if (!container.contains(e.relatedTarget as Node | null)) dropId = undefined;
  }}
  role="application"
  aria-label="Diagram preview. Drag items to move them; Shift-drag from one item to another to link them; drag the background or use the wheel to pan; Ctrl+wheel or +/− to zoom; 0 to fit. With an item selected, arrow keys nudge it."
  tabindex="0"
>
  {#if svg}
    <div
      class="content"
      bind:this={content}
      style:transform="translate({view.x}px, {view.y}px) scale({view.k})"
    >
      {@html svg}
      <svg class="overlay" viewBox={viewBox} width={size.w} height={size.h} aria-hidden="true">
        {#if origin}
          <g class="origin" transform="translate({origin[0]} {origin[1]}) scale({1 / view.k})">
            <circle r="3" />
            <text x="6" y="-6">0, 0</text>
          </g>
        {/if}
        {#if hoverCell}
          <polygon class="hover-cell" points={points(hoverCell)} />
        {/if}
        {#if targetGroup}
          <polygon class="target" points={points(targetGroup)} />
        {/if}
        {#if ghost}
          <polygon class="ghost" class:invalid={!ghost.valid} points={points(ghost.pts)} />
        {/if}
        {#if handle}
          <circle class="resize-handle" cx={handle[0]} cy={handle[1]} r={7 / view.k} />
        {/if}
        {#if joints?.sketch}
          <polyline class="sketch" points={points(joints.sketch)} />
        {/if}
        {#if joints}
          {#each joints.at as [x, y], i (i)}
            <circle class="joint" data-joint={i} cx={x} cy={y} r={6 / view.k}>
              <title>Joint {i + 1}: drag to move, double-click to remove</title>
            </circle>
          {/each}
        {/if}
        {#if linkLine}
          <line
            class="link-line"
            class:invalid={!linkLine.valid}
            x1={linkLine.from[0]}
            y1={linkLine.from[1]}
            x2={linkLine.to[0]}
            y2={linkLine.to[1]}
          />
          <circle class="link-end" cx={linkLine.to[0]} cy={linkLine.to[1]} r={4 / view.k} />
        {/if}
        {#if linkHandle && gesture.kind !== "link"}
          <g class="link-handle" transform="translate({linkHandle[0]} {linkHandle[1]}) scale({1 / view.k})">
            <title>Drag onto another item to link to it</title>
            <circle r="8" />
            <path d="M-3.5 0h7M1 -3.5 4.5 0 1 3.5" />
          </g>
        {/if}
      </svg>
    </div>
  {:else}
    <p class="empty">Nothing to show yet: fix the errors on the left.</p>
  {/if}

  {#if hint}
    <div class="badge" class:invalid={!hint.valid} role="status">{hint.text}</div>
  {:else if stale}
    <div class="badge" role="status">Showing the last valid render</div>
  {/if}

  {#if selectedLink && interactive}
    <div class="selbar" data-testid="selection">
      <strong>{selectedLink.from} → {selectedLink.to}</strong>
      <span class="dim">
        {selectedLink.via.length
          ? `${selectedLink.via.length} joint${selectedLink.via.length > 1 ? "s" : ""}`
          : "auto route"} · drag the line to add a joint
      </span>
      {#if selectedLink.via.length}
        <button type="button" onclick={() => onedit({ kind: "setVia", link: selectedLink.index, via: [] })} title="Remove `via` and let the router choose the way">Reset route</button>
      {/if}
      <button type="button" class="close" onclick={() => onselect(undefined)} aria-label="Deselect">✕</button>
    </div>
  {:else if selectedNode && interactive}
    <div class="selbar" data-testid="selection">
      <strong>{selectedNode.id}</strong>
      <span class="dim">{selectedNode.pinned ? `pinned at [${selectedNode.at.join(", ")}]` : "auto-placed"}</span>
      {#if selectedNode.pinned}
        <button type="button" onclick={() => onedit({ kind: "unpin", id: selectedNode.id })} title="Remove `at` and let layout place it">Unpin</button>
      {/if}
      <button type="button" class="close" onclick={() => onselect(undefined)} aria-label="Deselect">✕</button>
    </div>
  {/if}

  {#if axes || hoverInfo}
    <div class="guides" data-testid="guides">
      {#if axes}
        {#if compassDraw}
          {@const d = compassDraw}
          <svg class="compass" viewBox="0 0 88 54" width="106" height="65" role="img" aria-label="Axes; the layout flows along {axes.flowLabel}">
            <title>World axes as drawn; the thick arrow is the auto-layout flow (settings.layout.direction)</title>
            <defs>
              <marker id="guide-arrow" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="5" markerHeight="5" orient="auto">
                <path d="M0 0 6 3 0 6z" class="axis-head" />
              </marker>
              <marker id="guide-flow" viewBox="0 0 6 6" refX="4" refY="3" markerWidth="3.2" markerHeight="3.2" orient="auto">
                <path d="M0 0 6 3 0 6z" class="flow-head" />
              </marker>
            </defs>
            <polygon class="cell" points={d.cell} />
            <line class="axis" x1={d.o[0]} y1={d.o[1]} x2={d.ex[0]} y2={d.ex[1]} marker-end="url(#guide-arrow)" />
            <line class="axis" x1={d.o[0]} y1={d.o[1]} x2={d.ey[0]} y2={d.ey[1]} marker-end="url(#guide-arrow)" />
            <text class="axis-label" x={d.lx[0]} y={d.lx[1]}>x</text>
            <text class="axis-label" x={d.ly[0]} y={d.ly[1]}>y</text>
            <line class="flow" x1={d.f0[0]} y1={d.f0[1]} x2={d.f1[0]} y2={d.f1[1]} marker-end="url(#guide-flow)" />
          </svg>
        {/if}
      {/if}
      <div class="readout">
        {#if axes}
          <div><span class="dim">flow</span> <span class="flow-text">{axes.flowLabel}</span></div>
        {/if}
        {#if hoverInfo}
          <div data-testid="cursor-cell"><span class="dim">cell</span> <code>{fmtVec(hoverInfo.cell)}</code></div>
          {#if hoverInfo.group}
            <div data-testid="cursor-group"><span class="dim">in {hoverInfo.group.id}</span> <code>at: {fmtVec(hoverInfo.group.at)}</code></div>
          {/if}
          {#if hoverInfo.node}
            <div class="dim">on <code>{hoverInfo.node}</code></div>
          {/if}
        {/if}
      </div>
    </div>
  {/if}

  <div class="zoom" role="toolbar" aria-label="Zoom">
    <button type="button" class="toggle" aria-pressed={guides.compass} onclick={() => toggleGuide("compass")} title="Show the axes and the layout flow">Axes</button>
    <button type="button" class="toggle" aria-pressed={guides.coords} onclick={() => toggleGuide("coords")} title="Show the grid cell under the pointer">Coords</button>
    <span class="sep"></span>
    <button type="button" onclick={() => zoomBy(0.8)} aria-label="Zoom out" title="Zoom out (−)">−</button>
    <span class="level" data-testid="zoom-level">{Math.round(view.k * 100)}%</span>
    <button type="button" onclick={() => zoomBy(1.25)} aria-label="Zoom in" title="Zoom in (+)">+</button>
    <button type="button" onclick={doFit} title="Fit to view (0)">Fit</button>
  </div>
</div>

<style>
  .preview {
    position: relative;
    height: 100%;
    overflow: hidden;
    background: var(--canvas);
    cursor: grab;
    touch-action: none;
    outline: none;
  }
  .preview.panning {
    cursor: grabbing;
  }
  .preview.dragging {
    cursor: move;
  }
  .preview.linking {
    cursor: crosshair;
  }
  .preview:focus-visible {
    box-shadow: inset 0 0 0 2px var(--accent);
  }
  .content {
    position: absolute;
    left: 0;
    top: 0;
    transform-origin: 0 0;
    line-height: 0;
    transition: opacity 0.15s;
  }
  .stale .content {
    opacity: 0.45;
  }
  .content :global(svg) {
    display: block;
    user-select: none;
  }
  .interactive .content :global(g.resource[data-id]),
  .interactive .content :global(g.label[data-id]),
  .interactive .content :global(g.group text),
  .interactive .content :global(g.group.selected) {
    cursor: move;
  }
  .content :global(g.icon-drop) {
    filter: drop-shadow(0 0 2px var(--ok)) drop-shadow(0 0 6px var(--ok));
  }
  .content :global(g.selected) {
    filter: drop-shadow(0 0 1.5px var(--accent)) drop-shadow(0 0 4px var(--accent));
  }
  .content :global(g.link .hit) {
    pointer-events: stroke;
  }
  .interactive .content :global(g.link[data-id]) {
    cursor: pointer;
  }
  .interactive .content :global(g.link.selected) {
    cursor: copy;
  }
  .content :global(g.link-target) {
    filter: drop-shadow(0 0 2px var(--ok)) drop-shadow(0 0 6px var(--ok));
  }
  .content :global(g.link-refused) {
    filter: drop-shadow(0 0 2px rgb(220 38 38)) drop-shadow(0 0 6px rgb(220 38 38));
  }
  .dragging .content :global(g[transform]) {
    opacity: 0.85;
  }
  .overlay {
    position: absolute;
    left: 0;
    top: 0;
    pointer-events: none;
    overflow: visible;
  }
  .ghost {
    fill: rgb(34 197 94 / 0.25);
    stroke: rgb(22 163 74);
    stroke-width: 2;
    stroke-dasharray: 6 4;
  }
  .ghost.invalid {
    fill: rgb(239 68 68 / 0.25);
    stroke: rgb(220 38 38);
  }
  .target {
    fill: none;
    stroke: var(--accent);
    stroke-width: 3;
  }
  .resize-handle {
    pointer-events: auto;
    fill: var(--panel);
    stroke: var(--accent);
    stroke-width: 2;
    vector-effect: non-scaling-stroke;
    cursor: nwse-resize;
  }
  .link-handle {
    pointer-events: auto;
    cursor: crosshair;
  }
  .link-handle circle {
    fill: var(--accent);
    stroke: var(--panel);
    stroke-width: 2;
  }
  .link-handle path {
    fill: none;
    stroke: white;
    stroke-width: 1.75;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .link-line {
    stroke: var(--accent);
    stroke-width: 2.5;
    stroke-dasharray: 6 4;
    vector-effect: non-scaling-stroke;
  }
  .link-line.invalid {
    stroke: var(--muted);
  }
  .link-end {
    fill: var(--accent);
  }
  .joint {
    pointer-events: auto;
    fill: var(--panel);
    stroke: var(--accent);
    stroke-width: 2.5;
    vector-effect: non-scaling-stroke;
    cursor: move;
  }
  .sketch {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2;
    stroke-dasharray: 4 4;
    vector-effect: non-scaling-stroke;
    opacity: 0.8;
  }
  .empty {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: var(--muted);
    margin: 0;
  }
  .badge {
    position: absolute;
    top: 12px;
    left: 50%;
    transform: translateX(-50%);
    background: var(--warn-bg);
    color: var(--warn-ink);
    border: 1px solid var(--warn-border);
    padding: 4px 10px;
    border-radius: 999px;
    font-size: 12px;
    pointer-events: none;
    white-space: nowrap;
  }
  .badge:not(.invalid) {
    background: var(--panel);
    color: var(--text);
    border-color: var(--border);
  }
  .stale .badge:not(.invalid) {
    background: var(--warn-bg);
    color: var(--warn-ink);
    border-color: var(--warn-border);
  }
  .badge.invalid {
    background: #fef2f2;
    color: #991b1b;
    border-color: #fca5a5;
  }
  .selbar {
    position: absolute;
    left: 12px;
    bottom: 12px;
    display: flex;
    align-items: center;
    gap: 8px;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 4px 4px 4px 10px;
    box-shadow: var(--shadow);
    font-size: 12.5px;
    cursor: default;
  }
  .selbar strong {
    font-family: var(--mono);
    font-weight: 600;
  }
  .selbar .dim {
    color: var(--muted);
  }
  .selbar button {
    height: 26px;
    padding: 0 8px;
    border: 1px solid var(--border);
    background: var(--button);
    color: var(--text);
    border-radius: 5px;
    font: inherit;
    cursor: pointer;
  }
  .selbar button.close {
    border: none;
    background: none;
    color: var(--muted);
  }
  .zoom {
    position: absolute;
    right: 12px;
    bottom: 12px;
    display: flex;
    align-items: center;
    gap: 2px;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 3px;
    box-shadow: var(--shadow);
    cursor: default;
  }
  .zoom button {
    min-width: 28px;
    height: 28px;
    border: none;
    background: transparent;
    color: var(--text);
    border-radius: 5px;
    font: inherit;
    cursor: pointer;
  }
  .zoom button:hover {
    background: var(--hover);
  }
  .zoom .toggle {
    padding: 0 8px;
    font-size: 12px;
    color: var(--muted);
  }
  .zoom .toggle[aria-pressed="true"] {
    color: var(--accent);
    background: var(--hover);
  }
  .zoom .sep {
    width: 1px;
    align-self: stretch;
    margin: 3px 4px;
    background: var(--border);
  }
  .guides {
    position: absolute;
    left: 12px;
    top: 12px;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 10px 6px 6px;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 8px;
    box-shadow: var(--shadow);
    font-size: 12px;
    line-height: 1.6;
    pointer-events: none;
  }
  .guides .dim {
    color: var(--muted);
  }
  .guides code {
    font-family: var(--mono);
    font-variant-numeric: tabular-nums;
  }
  .flow-text {
    color: var(--accent);
    font-weight: 600;
  }
  .compass .axis {
    stroke: var(--muted);
    stroke-width: 1.25;
  }
  .compass .cell {
    fill: var(--hover);
    stroke: var(--border);
    stroke-dasharray: 2 2;
  }
  .compass .axis-head {
    fill: var(--muted);
  }
  .compass .flow {
    stroke: var(--accent);
    stroke-width: 3;
    stroke-linecap: round;
  }
  .compass .flow-head {
    fill: var(--accent);
  }
  .compass .axis-label {
    fill: var(--text);
    font-size: 10px;
    font-weight: 600;
    text-anchor: middle;
    dominant-baseline: central;
  }
  .overlay .hover-cell {
    fill: var(--accent);
    fill-opacity: 0.12;
    stroke: var(--accent);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
  }
  .overlay .origin circle {
    fill: var(--accent);
  }
  .overlay .origin text {
    fill: var(--accent);
    font-size: 10px;
    font-family: var(--mono);
  }
  .level {
    min-width: 46px;
    text-align: center;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: var(--muted);
  }
</style>
