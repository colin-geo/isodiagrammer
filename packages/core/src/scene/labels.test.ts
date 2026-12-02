import { describe, expect, test } from "vitest";
import { compile } from "../compile.ts";
import { project, S } from "./iso.ts";
import { boxesHit, labelCandidates, polygonHitsBox } from "./labels.ts";

describe("label geometry", () => {
  test("polygon vs box", () => {
    const diamond: [number, number][] = [
      [0, -10],
      [10, 0],
      [0, 10],
      [-10, 0],
    ];
    expect(polygonHitsBox(diamond, { x0: -2, y0: -2, x1: 2, y1: 2 })).toBe(true);
    // In the diamond's bounding box but outside the diamond itself.
    expect(polygonHitsBox(diamond, { x0: 7, y0: 7, x1: 10, y1: 10 })).toBe(false);
    expect(boxesHit({ x0: 0, y0: 0, x1: 2, y1: 2 }, { x0: 2, y0: 0, x1: 4, y1: 2 })).toBe(false);
  });

  test("candidates start at the path midpoint, then the longest segment", () => {
    const c = labelCandidates([
      [0, 0],
      [10, 0],
      [10, 40],
    ]);
    expect(c[0]).toEqual([10, 15]);
    expect(c[1]).toEqual([10, 20]);
  });
});

test("a link label whose midpoint is under a box moves to a clear spot", async () => {
  // A straight link runs right through the tall box "t", so its midpoint is inside it.
  const { scene } = await compile(`version: 1
resources:
  a: { at: [0, 0] }
  t: { at: [6, 0], size: [3, 1], height: 3 }
  b: { at: [14, 0] }
links:
  - { from: a, to: b, label: a long link label, route: straight }
`);
  const label = scene?.items.find((i) => i.role === "label" && i.id === "a->b");
  const text = label?.prims[0];
  if (text?.kind !== "text") throw new Error("no label");
  const box = scene?.items.find((i) => i.id === "t" && i.role === "resource");
  // Rough check: the label's anchor is outside the tall box's screen extent.
  const xs: number[] = [];
  const ys: number[] = [];
  for (const p of box?.prims ?? [])
    if (p.kind === "path")
      for (const m of p.d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)) {
        xs.push(Number(m[1]));
        ys.push(Number(m[2]));
      }
  const inside =
    text.x > Math.min(...xs) &&
    text.x < Math.max(...xs) &&
    text.y > Math.min(...ys) &&
    text.y < Math.max(...ys);
  expect(inside).toBe(false);
});

describe("resource labels", () => {
  const labelOf = async (text: string, id = "a") => {
    const r = await compile(text);
    expect(r.diagnostics).toEqual([]);
    const item = r.scene?.items.find((i) => i.role === "label" && i.id === id);
    const prim = item?.prims[0];
    if (prim?.kind !== "text") throw new Error("no label");
    const p = r.placement?.get(id);
    if (!p) throw new Error("not placed");
    return { item, prim, at: { x: p.abs[0], y: p.abs[1], w: p.size[0], d: p.size[1] } };
  };
  const doc = (props: string) => `version: 1\nresources:\n  a: { at: [2, 3], ${props} }\n`;
  const origin = (m: readonly number[] | undefined) => [m?.[4], m?.[5]];

  test("ground labels are centred on the middle of their edge, left by default", async () => {
    const { prim, at } = await labelOf(doc("labelPlane: ground"));
    expect(prim).toMatchObject({ anchor: "middle", size: 12 });
    expect(origin(prim.matrix)).toEqual(project(at.x + at.w / 2, at.y + at.d));
    expect(prim.y).toBeGreaterThan(0); // outside, below the edge
  });

  test("labelSize and labelSide move and scale a ground label", async () => {
    const { prim, at } = await labelOf(doc("labelPlane: ground, labelSide: right, labelSize: 20"));
    expect(prim.size).toBe(20);
    expect(origin(prim.matrix)).toEqual(project(at.x + at.w, at.y + at.d / 2));
    // reads up the screen to the right, along the right edge
    const [a, b] = prim.matrix as number[];
    expect(a).toBeGreaterThan(0);
    expect(b).toBeLessThan(0);
  });

  test("behind a solid, a ground label moves out past its height", async () => {
    const low = await labelOf(doc("labelPlane: ground, labelSide: back-right, height: 1"));
    const tall = await labelOf(doc("labelPlane: ground, labelSide: back-right, height: 3"));
    expect(low.prim.y).toBeLessThan(-S);
    expect(tall.prim.y).toBeCloseTo(low.prim.y - 2 * S);
  });

  test("a plane's label sits inside its back-right edge by default", async () => {
    const { prim, at } = await labelOf(doc("type: area, label: Bay"));
    expect(origin(prim.matrix)).toEqual(project(at.x + at.w / 2, at.y));
    expect(prim.y).toBeGreaterThan(0); // towards the inside
    const left = await labelOf(doc("type: area, label: Bay, labelSide: left"));
    expect(left.prim.y).toBeLessThan(0);
  });

  test.each([
    ["left", "end"],
    ["right", "start"],
    ["back-left", "end"],
    ["back-right", "start"],
  ])("an upright label on the %s side is anchored at its %s", async (side, anchor) => {
    const { prim } = await labelOf(doc(`labelSide: ${side}`));
    expect(prim).toMatchObject({ anchor, size: 13 });
  });

  test("upright labels are centred below by default and take labelSize", async () => {
    const { prim, at } = await labelOf(doc("labelSize: 18"));
    expect(prim).toMatchObject({ anchor: "middle", size: 18 });
    expect(prim.x).toBeCloseTo(project(at.x + at.w / 2, at.y + at.d / 2)[0]);
  });

  test("types can set the label side and size", async () => {
    const { prim } = await labelOf(
      "version: 1\ntypes:\n  svc: { labelSide: right, labelSize: 15 }\nresources:\n  a: { type: svc }\n",
    );
    expect(prim).toMatchObject({ anchor: "start", size: 15 });
  });
});
