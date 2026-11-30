import { describe, expect, test } from "vitest";
import { textWidth } from "./measure.ts";

/** Widths Chromium measured (getComputedTextLength) with the bundled Inter WOFF2 files. */
const CHROMIUM: [text: string, size: number, weight: number, width: number][] = [
  ["Customers", 12, 400, 61.56],
  ["Load balancer", 12, 400, 80.88],
  ["AVATAR", 12, 400, 44.91], // kerning
  ["Wa, To Yo", 13, 500, 61.56],
  ["PostgreSQL 16 (primary)", 14, 600, 165.33],
  ["Ünïcødé façade — ok", 14, 600, 143.89],
  ["Zürich / Łódź", 12, 700, 77.58],
  ["web->db", 12, 400, 50.09], // "->" is drawn as one arrow glyph
  ["kubectl apply -f", 12, 400, 89.58],
];

describe("textWidth", () => {
  test.each(CHROMIUM)("%s at %ipx/%i matches Chromium", (text, size, weight, width) => {
    expect(Math.abs(textWidth(text, size, weight) - width)).toBeLessThan(0.1);
  });

  test("scales linearly with size", () => {
    expect(textWidth("Customers", 24)).toBeCloseTo(2 * textWidth("Customers", 12), 6);
  });

  test("heavier weights are wider; unknown weights use the nearest", () => {
    expect(textWidth("Customers", 12, 700)).toBeGreaterThan(textWidth("Customers", 12, 400));
    expect(textWidth("Customers", 12, 450)).toBe(textWidth("Customers", 12, 400));
    expect(textWidth("Customers", 12, 900)).toBe(textWidth("Customers", 12, 700));
  });

  test("whitespace is collapsed and trimmed, as SVG text is", () => {
    expect(textWidth("  a \n  b  ", 12)).toBe(textWidth("a b", 12));
    expect(textWidth("", 12)).toBe(0);
  });

  test("characters outside the bundled font get an estimate (wide for CJK)", () => {
    expect(textWidth("日本", 10)).toBeCloseTo(20, 6);
    expect(textWidth("Ж", 10)).toBeCloseTo(6, 6);
  });
});
