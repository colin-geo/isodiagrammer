import { expect, type Page, test } from "@playwright/test";

const DOC = `version: 1
# Linking test document
resources:
  a: { at: [0, 0] }   # source
  b: { at: [10, 0] }
  c: { at: [5, 6] }
`;

const COS30 = Math.cos(Math.PI / 6);
const S = 32;

async function editorText(page: Page): Promise<string> {
  return page
    .locator(".cm-content")
    .evaluate((el) => [...el.querySelectorAll(".cm-line")].map((l) => l.textContent).join("\n"));
}

async function setDoc(page: Page, text: string) {
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  await page.keyboard.insertText(text);
}

/** Screen offset for a world-grid move of (dx, dy) cells at rotation 0. */
async function cells(page: Page, dx: number, dy: number) {
  const k =
    Number.parseInt((await page.getByTestId("zoom-level").textContent()) ?? "100", 10) / 100;
  return { x: (dx - dy) * COS30 * S * k, y: (dx + dy) * 0.5 * S * k };
}

async function centreOf(page: Page, selector: string) {
  const b = await page.locator(selector).first().boundingBox();
  if (!b) throw new Error(`${selector} not visible`);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

const solid = (id: string) => `.preview g.resource[data-id="${id}"]`;
const link = (id: string) => `.preview g.link[data-id="${id}"]`;

/** A point a fraction of the way along a link's drawn line, in page coordinates. */
async function onLink(page: Page, id: string, frac: number) {
  return page
    .locator(`${link(id)} path`)
    .first()
    .evaluate((el, f) => {
      const path = el as SVGPathElement;
      const p = path.getPointAtLength(path.getTotalLength() * f);
      const m = path.getScreenCTM() as DOMMatrix;
      const q = new DOMPoint(p.x, p.y).matrixTransform(m);
      return { x: q.x, y: q.y };
    }, frac);
}

async function drag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  opts: { shift?: boolean; during?: () => Promise<void> } = {},
) {
  if (opts.shift) await page.keyboard.down("Shift");
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await opts.during?.();
  await page.mouse.up();
  if (opts.shift) await page.keyboard.up("Shift");
}

const viaOf = (text: string) => {
  const m = /via: (\[\[.*\]\])/.exec(text);
  return m ? (JSON.parse(m[1] as string) as [number, number][]) : undefined;
};

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await setDoc(page, DOC);
  await expect(page.locator(solid("c"))).toBeVisible();
  await page.getByRole("button", { name: "Fit" }).click();
});

test("Shift-drag from one resource to another adds a link and selects it", async ({ page }) => {
  await drag(page, await centreOf(page, solid("a")), await centreOf(page, solid("b")), {
    shift: true,
    during: async () => {
      await expect(page.locator(".preview .badge")).toHaveText("Link a → b");
      await expect(page.locator(`${solid("b")}.link-target`)).toHaveCount(1);
    },
  });
  await expect.poll(() => editorText(page)).toContain("\nlinks:\n  - a -> b");
  expect(await editorText(page)).toContain("a: { at: [0, 0] }   # source");
  await expect(page.locator(link("a->b"))).toBeVisible();
  await expect(page.getByTestId("selection")).toContainText("a → b");

  // Dragging the same link again is refused, and changes nothing.
  await drag(page, await centreOf(page, solid("a")), await centreOf(page, solid("b")), {
    shift: true,
    during: async () => {
      await expect(page.locator(".preview .badge")).toHaveText("Can't link: Already linked to “b”");
    },
  });
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => editorText(page)).not.toContain("links:");
});

test("the link handle on a selected resource draws a link; dropping on nothing does not", async ({
  page,
}) => {
  await page.locator(solid("c")).click();
  const handle = await centreOf(page, ".link-handle");
  await drag(page, handle, { x: handle.x + 30, y: handle.y + 200 });
  await page.waitForTimeout(400);
  expect(await editorText(page)).not.toContain("links:");

  await page.locator(solid("c")).click();
  await drag(page, await centreOf(page, ".link-handle"), await centreOf(page, solid("a")));
  await expect.poll(() => editorText(page)).toContain("  - c -> a");
});

test("dragging a selected link's line adds a joint; joints move, and double-click removes them", async ({
  page,
}) => {
  await setDoc(page, `${DOC}links:\n  - a -> b   # main\n`);
  await expect(page.locator(link("a->b"))).toBeVisible();

  // Select the link by clicking its line.
  await page.mouse.click(...(Object.values(await onLink(page, "a->b", 0.5)) as [number, number]));
  await expect(page.getByTestId("selection")).toContainText("auto route");

  // Drag the middle of the line three cells away: a new joint.
  const mid = await onLink(page, "a->b", 0.5);
  const by = await cells(page, 0, 4);
  await drag(page, mid, { x: mid.x + by.x, y: mid.y + by.y });
  await expect
    .poll(() => editorText(page))
    .toMatch(/- \{ from: a, to: b, via: \[\[\d+, \d+\]\] \} {3}# main/);
  const first = viaOf(await editorText(page)) as [number, number][];
  await expect(page.locator(".joint")).toHaveCount(1);
  await expect(page.getByTestId("selection")).toContainText("1 joint");

  // Move the joint one cell along x.
  const joint = await centreOf(page, ".joint");
  const step = await cells(page, 1, 0);
  await drag(page, joint, { x: joint.x + step.x, y: joint.y + step.y });
  await expect
    .poll(async () => viaOf(await editorText(page)))
    .toEqual([[(first[0] as [number, number])[0] + 1, (first[0] as [number, number])[1]]]);

  // Double-click removes it.
  await page.waitForTimeout(300); // let the re-render place the joint
  await page.locator(".joint").first().dblclick();
  await expect.poll(() => editorText(page)).toContain("- a -> b   # main");
  await expect(page.locator(".joint")).toHaveCount(0);
});

test("Reset route removes all joints in one undoable step", async ({ page }) => {
  await setDoc(page, `${DOC}links:\n  - { from: a, to: b, via: [[5, 4], [8, 4]] }\n`);
  await expect(page.locator(link("a->b"))).toBeVisible();
  await page.mouse.click(...(Object.values(await onLink(page, "a->b", 0.5)) as [number, number]));
  await expect(page.locator(".joint")).toHaveCount(2);
  await page.getByRole("button", { name: "Reset route" }).click();
  await expect.poll(() => editorText(page)).toContain("- a -> b\n");
  await expect(page.locator(".joint")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => editorText(page)).toContain("via: [[5, 4], [8, 4]]");
});
