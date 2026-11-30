import { expect, type Page, test } from "@playwright/test";
import { strToU8, zipSync } from "fflate";

// Small document whose resources stay clear of the side panel at the default fit.
const DOC = `version: 1
# Icon picker test document
resources:
  a: { type: server }   # keep this comment
  b: { type: database }
links:
  - a -> b
`;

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

const panel = (page: Page) => page.getByRole("complementary", { name: "Icons" });
const tile = (page: Page, id: string) => panel(page).getByRole("button", { name: id, exact: true });

/** Centre of a box's top face, checked to be the resource itself (not something above it). */
async function topFace(page: Page, id: string) {
  const p = await page.evaluate((id) => {
    const g = document.querySelector(`.preview g.resource[data-id="${id}"]`);
    const faces = g?.querySelectorAll("path");
    const r = faces?.[faces.length - 1]?.getBoundingClientRect();
    if (!g || !r) return undefined;
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    return document.elementFromPoint(x, y)?.closest("g.resource") === g ? { x, y } : undefined;
  }, id);
  if (!p) throw new Error(`${id} isn't visible`);
  return p;
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    localStorage.clear();
    await new Promise((r) => {
      const req = indexedDB.deleteDatabase("isodiagrammer");
      req.onsuccess = req.onerror = req.onblocked = r;
    });
  });
  await page.reload();
  await setDoc(page, DOC);
  await expect(page.locator('.preview g.resource[data-id="b"]')).toBeVisible();
  await page.getByRole("button", { name: "Icons" }).click();
  await expect(tile(page, "brands/42-group")).toBeVisible();
});

test("picking an icon for the selected resource declares the pack too; one undo reverts both", async ({
  page,
}) => {
  await page.locator(".cm-line", { hasText: "b: { type: database }" }).click();
  await expect(panel(page)).toContainText("Click an icon to set it on b");
  await panel(page).getByLabel("Search icons").fill("database");
  await tile(page, "solid/database").click();

  await expect
    .poll(() => editorText(page))
    .toContain("b: { type: database, icon: fa:solid/database }");
  const text = await editorText(page);
  expect(text).toContain("icons:\n  packs:\n    fa: builtin:fontawesome-free\n\n# Icon picker");
  expect(text).toContain("# keep this comment");
  await expect(page.getByTestId("status")).toContainText("No problems");
  await expect(page.locator('.preview symbol[viewBox="0 0 448 512"]')).toHaveCount(1);

  // Focus is still on the tile: Ctrl+Z there undoes the document edit.
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => editorText(page)).toBe(DOC);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(() => editorText(page)).toContain("icon: fa:solid/database");
});

test("with nothing selected, a pick is inserted at the cursor", async ({ page }) => {
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("# ");
  await tile(page, "brands/42-group").click();
  await expect.poll(() => editorText(page)).toContain("# fa:brands/42-group");
  expect(await editorText(page)).toContain("fa: builtin:fontawesome-free");
});

test("dragging an icon onto a resource sets it, reusing the declared pack name", async ({
  page,
}) => {
  await setDoc(
    page,
    `version: 1\nicons: { packs: { kube: builtin:kubernetes } }\n${DOC.slice(11)}`,
  );
  await expect(page.locator('.preview g.resource[data-id="a"]')).toBeVisible();
  await page.getByRole("tab", { name: "Kubernetes icons" }).click();
  await panel(page).getByLabel("Search icons").fill("pod");
  const from = await tile(page, "resources/unlabeled/pod").boundingBox();
  if (!from) throw new Error("no tile");
  const to = await topFace(page, "a");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(() => editorText(page))
    .toContain("a: { type: server, icon: kube:resources/unlabeled/pod }   # keep this comment");
  expect((await editorText(page)).match(/builtin:kubernetes/g)).toHaveLength(1);
});

test("uploaded vendor zips become local packs, usable and listed in Credits", async ({ page }) => {
  const svg = (c: string) =>
    strToU8(`<svg viewBox="0 0 8 8"><rect width="8" height="8" fill="${c}"/></svg>`);
  const zip = zipSync({
    "Asset-Package/Architecture-Service-Icons_1/Arch_Compute/64/Arch_Amazon-EC2_64.svg":
      svg("#ed7100"),
  });
  page.once("dialog", (d) => d.accept("aws"));
  await panel(page)
    .getByTestId("pack-zip-input")
    .setInputFiles({
      name: "Asset-Package.zip",
      mimeType: "application/zip",
      buffer: Buffer.from(zip),
    });
  await expect(panel(page).getByRole("tab", { name: "aws" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(panel(page).getByRole("status")).toContainText("Added 1 icons as local:aws");

  await page.locator(".cm-line", { hasText: "a: { type: server }" }).click();
  await page.keyboard.press("Home"); // onto the key, not the trailing comment
  await tile(page, "service/ec2").click();
  await expect.poll(() => editorText(page)).toContain("a: { type: server, icon: aws:service/ec2 }");
  expect(await editorText(page)).toContain("aws: local:aws");
  await expect(page.getByTestId("status")).toContainText("No problems");
  await expect(page.locator(".preview symbol rect")).toHaveAttribute("fill", "currentColor");

  // Survives a reload (IndexedDB).
  await page.reload();
  await expect(page.getByTestId("status")).toContainText("No problems");

  await page.getByRole("button", { name: "Help", exact: true }).click();
  await page.getByRole("button", { name: "Credits" }).click();
  const credits = page.getByRole("complementary", { name: "Credits" });
  await expect(credits).toContainText("Font Awesome Free");
  await expect(credits).toContainText("Kubernetes icons");
  await expect(credits).toContainText("Inter");
  await expect(credits).toContainText("AWS Architecture Icons");
  await expect(credits).toContainText("elkjs");
});
