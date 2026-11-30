import { describe, expect, test } from "vitest";
import { compile } from "../compile.ts";
import { resolveText } from "../test-helpers.ts";
import { textWidth } from "../text/measure.ts";
import { wrapText } from "./notes.ts";

const DOC = `version: 1
resources:
  web: {}
  db: { type: database }
links:
  - web -> db
notes:
  items:
    - { attachTo: db, text: Backed up nightly }
    - Free-standing remark
    - { attachTo: web->db, text: TLS }
    - { attachTo: db, text: Second note on db }
`;

describe("notes", () => {
  test("only attached notes are numbered, in document order", async () => {
    const { model, diagnostics } = await resolveText(DOC);
    expect(diagnostics).toEqual([]);
    expect(model.notes?.panel).toBe("right");
    expect(model.notes?.title).toBe("Notes");
    expect(model.notes?.items.map((n) => [n.number, n.target?.kind])).toEqual([
      [1, "resource"],
      [undefined, undefined],
      [2, "link"],
      [3, "resource"],
    ]);
  });

  test("unknown targets are reported; the note stays, unnumbered", async () => {
    const { model, diagnostics } = await resolveText(
      "version: 1\nnotes:\n  items:\n    - { attachTo: nope, text: hi }\n",
    );
    expect(diagnostics.map((d) => d.code)).toEqual(["E_UNKNOWN_NOTE_TARGET"]);
    expect(model.notes?.items[0]).toMatchObject({ text: "hi", number: undefined });
  });

  test("render: markers carry the target id; the panel lists every note", async () => {
    const r = await compile(DOC);
    const svg = r.svg ?? "";
    expect(svg).toContain('<g class="note" data-id="db">');
    expect(svg).toContain('<g class="note" data-id="web-&gt;db">');
    // db has two markers, side by side in one item
    const db = svg.slice(svg.indexOf('data-id="db">', svg.indexOf('class="note"')));
    expect(db.slice(0, db.indexOf("</g>")).match(/>[13]</g)).toEqual([">1<", ">3<"]);
    for (const text of ["Notes", "Backed up nightly", "Free-standing remark", "TLS"])
      expect(svg).toContain(`>${text}<`);
  });

  test("the panel goes outside the diagram, on the chosen side", async () => {
    const base = (await compile("version: 1\nresources:\n  a: {}\n")).scene?.bounds;
    const side = async (panel: string) =>
      (
        await compile(
          `version: 1\nresources:\n  a: {}\nnotes:\n  panel: ${panel}\n  items: [hello]\n`,
        )
      ).scene?.bounds;
    if (!base) throw new Error("no bounds");
    const right = await side("right");
    const left = await side("left");
    const bottom = await side("bottom");
    expect(right?.maxX).toBeGreaterThan(base.maxX + 40);
    expect(right?.minX).toBe(base.minX);
    expect(left?.minX).toBeLessThan(base.minX - 40);
    expect(bottom?.maxY).toBeGreaterThan(base.maxY + 30);
  });

  test("an empty title drops the heading", async () => {
    const svg = (await compile('version: 1\nnotes:\n  title: ""\n  items: [x]\n')).svg ?? "";
    expect(svg).not.toContain(">Notes<");
  });
});

describe("wrapText", () => {
  test("wraps at the width, keeps explicit line breaks", () => {
    const lines = wrapText("one two three four five six seven eight nine ten", 80, 12);
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(textWidth(l, 12)).toBeLessThanOrEqual(80);
    expect(wrapText("a\nb", 200, 12)).toEqual(["a", "b"]);
    expect(wrapText("supercalifragilistic", 10, 12)).toEqual(["supercalifragilistic"]);
  });
});
