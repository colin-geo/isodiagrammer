/**
 * The notes overlay (PLAN.md §4.1): numbered markers on the things notes are attached to,
 * and a panel beside the diagram listing every note. Everything here is in screen space,
 * laid out after the diagram itself so the panel can sit outside its bounds.
 */
import type { NotesModel } from "../resolve/resolve.ts";
import { textWidth } from "../text/measure.ts";
import type { Bounds, Prim, SceneItem } from "./build.ts";
import type { Pt } from "./iso.ts";
import type { Theme } from "./theme.ts";

export const NOTE = {
  marker: 9,
  gap: 40,
  pad: 14,
  textWidth: 220,
  size: 12,
  line: 17,
  titleSize: 13,
  entryGap: 8,
} as const;

/** Greedy word wrap with the engine's text metrics; explicit newlines are kept. */
export function wrapText(text: string, width: number, size: number): string[] {
  const lines: string[] = [];
  for (const para of text.replace(/\r\n/g, "\n").trimEnd().split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && textWidth(next, size) > width) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

const circle = (cx: number, cy: number, r: number) =>
  `M${cx - r} ${cy} A${r} ${r} 0 1 0 ${cx + r} ${cy} A${r} ${r} 0 1 0 ${cx - r} ${cy} Z`;

const roundedRect = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y} H${x + w - r} A${r} ${r} 0 0 1 ${x + w} ${y + r} V${y + h - r} A${r} ${r} 0 0 1 ${x + w - r} ${y + h} H${x + r} A${r} ${r} 0 0 1 ${x} ${y + h - r} V${y + r} A${r} ${r} 0 0 1 ${x + r} ${y} Z`;

function marker(cx: number, cy: number, n: number, theme: Theme, r: number = NOTE.marker): Prim[] {
  return [
    { kind: "path", d: circle(cx, cy, r), fill: theme.note, stroke: theme.halo, strokeWidth: 1.5 },
    {
      kind: "text",
      x: cx,
      y: cy + r * 0.42,
      text: String(n),
      size: r * 1.15,
      fill: theme.noteInk,
      anchor: "middle",
      weight: 700,
    },
  ];
}

/**
 * Scene items for the notes. `anchors` gives, per target id, the screen point a marker
 * sits on; `diagram` is the diagram's bounds (the panel goes outside them). `grow` extends
 * the scene bounds.
 */
export function noteItems(
  notes: NotesModel,
  anchors: ReadonlyMap<string, Pt>,
  diagram: Bounds,
  theme: Theme,
  grow: (p: Pt) => void,
): SceneItem[] {
  if (notes.items.length === 0) return [];
  const items: SceneItem[] = [];

  // ---- markers: several notes on one target sit side by side ----------------------------
  const byTarget = new Map<string, number[]>();
  for (const n of notes.items)
    if (n.target && n.number !== undefined)
      byTarget.set(n.target.id, [...(byTarget.get(n.target.id) ?? []), n.number]);
  for (const [id, numbers] of byTarget) {
    const at = anchors.get(id);
    if (!at) continue;
    const step = NOTE.marker * 2 + 3;
    const x0 = at[0] - ((numbers.length - 1) * step) / 2;
    const prims = numbers.flatMap((n, i) => marker(x0 + i * step, at[1], n, theme));
    grow([x0 - NOTE.marker - 2, at[1] - NOTE.marker - 2]);
    grow([x0 + (numbers.length - 1) * step + NOTE.marker + 2, at[1] + NOTE.marker + 2]);
    items.push({ id, role: "note", layer: "overlay", prims });
  }

  // ---- panel ----------------------------------------------------------------------------
  const diagramW = Number.isFinite(diagram.minX) ? diagram.maxX - diagram.minX : 400;
  const textW =
    notes.panel === "bottom"
      ? Math.max(NOTE.textWidth, Math.min(640, diagramW - 2 * NOTE.pad - 2 * NOTE.marker - 10))
      : NOTE.textWidth;
  const indent = NOTE.marker * 2 + 10;
  const width = NOTE.pad * 2 + indent + textW;
  const entries = notes.items.map((n) => ({ note: n, lines: wrapText(n.text, textW, NOTE.size) }));
  const titleH = notes.title ? NOTE.titleSize + 12 : 0;
  const bodyH = entries.reduce(
    (h, e, i) =>
      h + Math.max(e.lines.length * NOTE.line, NOTE.marker * 2) + (i ? NOTE.entryGap : 0),
    0,
  );
  const height = NOTE.pad * 2 + titleH + bodyH;

  const finite = Number.isFinite(diagram.minX);
  const [x, y] =
    notes.panel === "bottom"
      ? [finite ? diagram.minX : 0, (finite ? diagram.maxY : 0) + NOTE.gap * 0.75]
      : notes.panel === "left"
        ? [(finite ? diagram.minX : 0) - NOTE.gap - width, finite ? diagram.minY : 0]
        : [(finite ? diagram.maxX : 0) + NOTE.gap, finite ? diagram.minY : 0];
  grow([x, y]);
  grow([x + width, y + height]);

  const prims: Prim[] = [
    {
      kind: "path",
      d: roundedRect(x, y, width, height, 8),
      fill: theme.paper,
      stroke: theme.gridMajor,
      strokeWidth: 1,
    },
  ];
  let cy = y + NOTE.pad;
  if (notes.title) {
    prims.push({
      kind: "text",
      x: x + NOTE.pad,
      y: cy + NOTE.titleSize,
      text: notes.title,
      size: NOTE.titleSize,
      fill: theme.text,
      anchor: "start",
      weight: 600,
    });
    cy += titleH;
  }
  entries.forEach(({ note, lines }, i) => {
    if (i) cy += NOTE.entryGap;
    const mx = x + NOTE.pad + NOTE.marker;
    if (note.number !== undefined) prims.push(...marker(mx, cy + NOTE.marker, note.number, theme));
    else
      prims.push({
        kind: "path",
        d: circle(mx, cy + NOTE.marker, 2.5),
        fill: theme.mutedText,
      });
    lines.forEach((line, j) => {
      prims.push({
        kind: "text",
        x: x + NOTE.pad + indent,
        y: cy + NOTE.size + 1 + j * NOTE.line,
        text: line,
        size: NOTE.size,
        fill: theme.text,
        anchor: "start",
      });
    });
    cy += Math.max(lines.length * NOTE.line, NOTE.marker * 2);
  });
  items.push({ role: "note", layer: "overlay", prims });
  return items;
}
