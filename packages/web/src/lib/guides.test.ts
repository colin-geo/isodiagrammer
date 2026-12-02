import type { LayoutInfo, NodeInfo } from "@isodiagrammer/core";
import { describe, expect, test } from "vitest";
import { cellInfo, compass, fmtVec } from "./guides.ts";

const node = (id: string, kind: NodeInfo["kind"], abs: [number, number], size: [number, number]) =>
  ({
    id,
    kind,
    abs,
    size,
    at: abs,
    parent: undefined,
    height: 1,
    pinned: true,
    fixedSize: false,
    key: undefined,
    entry: undefined,
  }) as NodeInfo;

const LAYOUT: LayoutInfo = {
  rotation: 0,
  direction: "right",
  groupPadding: 2,
  nodes: [
    node("vpc", "group", [0, 0], [12, 10]),
    node("subnet", "group", [2, 2], [6, 5]),
    node("web", "resource", [3, 3], [2, 2]),
  ],
  links: [],
};

describe("compass", () => {
  test("at rotation 0, +x points to the lower right and +y to the lower left", () => {
    const c = compass(0, "right");
    expect(c.x[0]).toBeGreaterThan(0);
    expect(c.x[1]).toBeGreaterThan(0);
    expect(c.y[0]).toBeLessThan(0);
    expect(c.y[1]).toBeGreaterThan(0);
    expect(Math.hypot(...c.x)).toBeCloseTo(1);
    expect(c.flow).toEqual(c.x);
    expect(c.flowLabel).toBe("+x");
  });

  test.each([
    ["down", "+y", (c: ReturnType<typeof compass>) => c.y],
    ["left", "−x", (c: ReturnType<typeof compass>) => [-c.x[0], -c.x[1]]],
    ["up", "−y", (c: ReturnType<typeof compass>) => [-c.y[0], -c.y[1]]],
  ] as const)("flow %s is %s", (direction, label, expected) => {
    const c = compass(0, direction);
    expect(c.flowLabel).toBe(label);
    expect(c.flow[0]).toBeCloseTo(expected(c)[0] as number);
    expect(c.flow[1]).toBeCloseTo(expected(c)[1] as number);
  });

  test("rotation turns the axes on screen", () => {
    // turned 90°, world +x is drawn where +y was
    const c = compass(90, "right");
    const c0 = compass(0, "right");
    expect(c.x[0]).toBeCloseTo(c0.y[0]);
    expect(c.x[1]).toBeCloseTo(c0.y[1]);
  });
});

describe("cellInfo", () => {
  test("floors to the cell and reports the innermost group's relative position", () => {
    expect(cellInfo(LAYOUT, [4.7, 6.2])).toEqual({
      cell: [4, 6],
      group: { id: "subnet", at: [2, 4] },
    });
  });

  test("names a resource whose footprint covers the cell", () => {
    expect(cellInfo(LAYOUT, [3.1, 4.9])).toMatchObject({ cell: [3, 4], node: "web" });
  });

  test("outside every group, and negative cells", () => {
    expect(cellInfo(LAYOUT, [-0.5, 20])).toEqual({ cell: [-1, 20] });
    expect(cellInfo(undefined, [1.5, 1.5])).toEqual({ cell: [1, 1] });
  });

  test("formats like the YAML", () => {
    expect(fmtVec([3, -2])).toBe("[3, -2]");
  });
});
