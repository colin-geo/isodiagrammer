/**
 * Canvas guides: the axes compass (which way +x, +y and the layout flow point on screen)
 * and the coordinate readout (the grid cell under the pointer, and the `at` it would have
 * inside the group it falls in). Pure geometry; the preview draws them.
 */
import type { LayoutInfo, NodeInfo, Pt, Vec2 } from "@isodiagrammer/core";
import { worldVecToScreen } from "@isodiagrammer/core";

type Rotation = LayoutInfo["rotation"];
type Direction = LayoutInfo["direction"];

const FLOW: Record<Direction, { vec: Vec2; label: string }> = {
  right: { vec: [1, 0], label: "+x" },
  down: { vec: [0, 1], label: "+y" },
  left: { vec: [-1, 0], label: "−x" },
  up: { vec: [0, -1], label: "−y" },
};

const unit = ([x, y]: Pt): Pt => {
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
};

export interface Compass {
  /** screen unit vectors of world +x and +y */
  x: Pt;
  y: Pt;
  /** screen unit vector of the auto-layout flow, and its axis name (+x, −y, …) */
  flow: Pt;
  flowLabel: string;
}

export function compass(rotation: Rotation, direction: Direction): Compass {
  const f = FLOW[direction];
  return {
    x: unit(worldVecToScreen([1, 0], rotation)),
    y: unit(worldVecToScreen([0, 1], rotation)),
    flow: unit(worldVecToScreen(f.vec, rotation)),
    flowLabel: f.label,
  };
}

export interface CellInfo {
  /** world grid cell (its back corner) */
  cell: Vec2;
  /** innermost group containing the cell, and the cell relative to it (its `at` there) */
  group?: { id: string; at: Vec2 };
  /** resource whose footprint covers the cell */
  node?: string;
}

const covers = (n: NodeInfo, [x, y]: Vec2) =>
  x >= n.abs[0] && x < n.abs[0] + n.size[0] && y >= n.abs[1] && y < n.abs[1] + n.size[1];
const area = (n: NodeInfo) => n.size[0] * n.size[1];

/** Describe the grid cell at an (unsnapped) world point. */
export function cellInfo(layout: LayoutInfo | undefined, world: Vec2): CellInfo {
  const cell: Vec2 = [Math.floor(world[0]), Math.floor(world[1])];
  const info: CellInfo = { cell };
  if (!layout) return info;
  let group: NodeInfo | undefined;
  let node: NodeInfo | undefined;
  for (const n of layout.nodes) {
    if (!covers(n, cell)) continue;
    if (n.kind === "group") {
      if (!group || area(n) < area(group)) group = n;
    } else if (!node || area(n) < area(node)) node = n;
  }
  if (group) info.group = { id: group.id, at: [cell[0] - group.abs[0], cell[1] - group.abs[1]] };
  if (node) info.node = node.id;
  return info;
}

export const fmtVec = ([x, y]: Vec2) => `[${x}, ${y}]`;
