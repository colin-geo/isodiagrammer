/**
 * The CLI's PNGs draw labels with the bundled Inter, so they match the widths the engine
 * measured. resvg reports only ink bounds, so each string is drawn between two "I"s and the
 * bounds of "II" alone are subtracted, leaving its advance width.
 */

import { textWidth } from "@isodiagrammer/core";
import { FONT_FAMILY } from "@isodiagrammer/fonts";
import { ttfFiles } from "@isodiagrammer/fonts/node";
import { Resvg } from "@resvg/resvg-js";
import { describe, expect, test } from "vitest";

const SIZE = 100;

function inkWidth(text: string, weight: number): number {
  const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="200"><text x="10" y="150" font-family="${FONT_FAMILY}" font-size="${SIZE}" font-weight="${weight}">${esc}</text></svg>`;
  const r = new Resvg(svg, { font: { fontFiles: ttfFiles(), loadSystemFonts: false } });
  const box = r.getBBox();
  if (!box) throw new Error("nothing drawn");
  return box.width;
}

describe("PNG labels use the metrics the engine measures with", () => {
  const strings = ["Customers", "Load balancer", "AVATAR", "Wa, To", "api->db", "Zürich façade"];
  test.each([400, 500, 600, 700])("weight %i", (weight) => {
    const bars = inkWidth("II", weight);
    for (const s of strings) {
      const drawn = inkWidth(`I${s}I`, weight) - bars;
      const measured = textWidth(s, SIZE, weight);
      // Kerning against the "I"s is zero in Inter, so this is the string's advance width.
      expect(Math.abs(drawn - measured) / measured, s).toBeLessThan(0.005);
    }
  });
});
