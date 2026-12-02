import { expect, test } from "vitest";
import { compile } from "../compile.ts";
import { layoutInfo } from "./info.ts";

test("layoutInfo summarises placement with source ranges", async () => {
  const text = `version: 1
groups:
  g: { at: [10, 10], size: [8, 8] }
resources:
  a: { in: g, at: [2, 2], type: database }
  b: {}
`;
  const info = layoutInfo(await compile(text));
  expect(info?.rotation).toBe(0);
  const byId = Object.fromEntries((info?.nodes ?? []).map((n) => [n.id, n]));
  expect(byId.a).toMatchObject({
    kind: "resource",
    parent: "g",
    at: [2, 2],
    abs: [12, 12],
    pinned: true,
    height: 1.4,
  });
  expect(byId.g).toMatchObject({ kind: "group", fixedSize: true, height: 0 });
  expect(byId.b?.pinned).toBe(false);
  const a = byId.a;
  expect(a?.key && text.slice(a.key.from, a.key.to)).toBe("a");
  expect(a?.entry && text.slice(a.entry.from, a.entry.to)).toBe(
    "a: { in: g, at: [2, 2], type: database }",
  );
});

test("layoutInfo lists drawn links with their source index, via and world route", async () => {
  const text = `version: 1
settings: { view: { rotation: 90 } }
resources:
  a: { at: [0, 0] }
  b: { at: [6, 0] }
links:
  - a -> missing
  - { from: a, to: b, via: [[3, 4]] }
`;
  const info = layoutInfo(await compile(text));
  expect(info?.links).toHaveLength(1);
  const l = info?.links[0];
  expect(l).toMatchObject({ id: "a->b", index: 1, from: "a", to: "b", via: [[3, 4]] });
  expect(l?.entry && text.slice(l.entry.from, l.entry.to)).toBe(
    "{ from: a, to: b, via: [[3, 4]] }",
  );
  // World coordinates, whatever the rotation: the route passes through the via cell's centre.
  const pts = l?.points ?? [];
  const onRoute = pts.slice(1).some((q, i) => {
    const p = pts[i] as readonly [number, number];
    const cross = (q[0] - p[0]) * (4.5 - p[1]) - (q[1] - p[1]) * (3.5 - p[0]);
    const within = (3.5 - p[0]) * (3.5 - q[0]) <= 1e-9 && (4.5 - p[1]) * (4.5 - q[1]) <= 1e-9;
    return Math.abs(cross) < 1e-9 && within;
  });
  expect(onRoute).toBe(true);
});
