import { expect, type Page, test } from "@playwright/test";

const DOC = `version: 1
settings:
  layout: { direction: down }
groups:
  vpc: { at: [0, 0], size: [10, 8] }
resources:
  web: { in: vpc, at: [2, 2] }
`;

async function setDoc(page: Page, text: string) {
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  await page.keyboard.insertText(text);
}

/** Page point at the centre of a world cell's floor (rotation 0), via the diagram's own CTM. */
async function cellCentre(page: Page, x: number, y: number) {
  return page.locator(".preview .content > svg:not(.overlay)").evaluate(
    (svg, [cx, cy]) => {
      const S = 32;
      const sx = (cx - cy) * Math.cos(Math.PI / 6) * S;
      const sy = (cx + cy) * 0.5 * S;
      const m = (svg as SVGSVGElement).getScreenCTM() as DOMMatrix;
      const q = new DOMPoint(sx, sy).matrixTransform(m);
      return { x: q.x, y: q.y };
    },
    [x + 0.5, y + 0.5] as const,
  );
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await setDoc(page, DOC);
  await expect(page.locator('.preview g.resource[data-id="web"]')).toBeVisible();
  await page.getByRole("button", { name: "Fit" }).click();
});

test("the compass shows the layout flow; hovering shows the cell and its at in the group", async ({
  page,
}) => {
  const guides = page.getByTestId("guides");
  await expect(guides).toContainText("flow +y");
  await expect(page.getByTestId("cursor-cell")).toHaveCount(0);

  const p = await cellCentre(page, 6, 5);
  await page.mouse.move(p.x, p.y);
  await expect(page.getByTestId("cursor-cell")).toHaveText("cell [6, 5]");
  await expect(page.getByTestId("cursor-group")).toHaveText("in vpc at: [6, 5]");
  await expect(page.locator(".overlay .hover-cell")).toHaveCount(1);

  const off = await cellCentre(page, 12, 3);
  await page.mouse.move(off.x, off.y);
  await expect(page.getByTestId("cursor-cell")).toHaveText("cell [12, 3]");
  await expect(page.getByTestId("cursor-group")).toHaveCount(0);
});

test("the guides can be turned off, and stay off after a reload", async ({ page }) => {
  await page.getByRole("button", { name: "Coords" }).click();
  await expect(page.getByRole("button", { name: "Coords" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  const p = await cellCentre(page, 6, 5);
  await page.mouse.move(p.x, p.y);
  await expect(page.getByTestId("cursor-cell")).toHaveCount(0);
  await expect(page.locator(".overlay .origin")).toHaveCount(0);

  await page.getByRole("button", { name: "Axes" }).click();
  await expect(page.getByTestId("guides")).toHaveCount(0);

  await page.reload();
  await expect(page.locator('.preview g.resource[data-id="web"]')).toBeVisible();
  await expect(page.getByTestId("guides")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Axes" })).toHaveAttribute("aria-pressed", "false");
});
