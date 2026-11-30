import { expect, type Page, test } from "@playwright/test";

const DOC = "version: 1\n# shared via link ☕\nresources:\n  alpha: { type: database }\n";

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

test.describe("share links", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test("Share copies a link that opens the diagram in a fresh browser", async ({
    page,
    browser,
  }) => {
    await page.goto("/");
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await setDoc(page, DOC);
    await expect(page.locator('.preview [data-id="alpha"]').first()).toBeVisible();
    await page.getByRole("button", { name: "Share" }).click();
    await expect(page.getByTestId("notice")).toContainText("Share link copied");
    const url = await page.evaluate(() => navigator.clipboard.readText());
    expect(url).toMatch(/\/#v1=[\w-]+&name=checkout-platform\.yaml$/);

    const other = await (await browser.newContext()).newPage();
    await other.goto(url);
    await expect(other.locator('.preview [data-id="alpha"]').first()).toBeVisible();
    expect(await editorText(other)).toBe(DOC);
    await expect(other.getByTestId("doc-name")).toHaveText("checkout-platform.yaml");
    expect(new URL(other.url()).hash).toBe(""); // a reload won't re-import it
    await other.reload();
    expect(await editorText(other)).toBe(DOC); // …and the autosave has it
  });

  test("opening a link over unsaved work asks first; declining keeps the work", async ({
    page,
  }) => {
    await page.goto("/");
    await setDoc(page, "version: 1\nresources:\n  mine: {}\n");
    await expect(page.locator('.preview [data-id="mine"]').first()).toBeVisible();
    await page.getByRole("button", { name: "Share" }).click();
    const url = await page.evaluate(() => navigator.clipboard.readText());
    await setDoc(page, "version: 1\nresources:\n  unsaved: {}\n");
    await expect(page.locator('.preview [data-id="unsaved"]').first()).toBeVisible();

    page.once("dialog", (d) => d.dismiss());
    await page.goto(url); // same document, new fragment: hashchange
    await expect(page.locator('.preview [data-id="unsaved"]').first()).toBeVisible();

    page.once("dialog", (d) => d.accept());
    await page.goto(`${url.split("#")[0]}#${url.split("#")[1]}`);
    await expect(page.locator('.preview [data-id="mine"]').first()).toBeVisible();
  });
});

test("installable and works offline after the first visit", async ({ page, context }) => {
  await page.goto("/");
  const manifest = await page.locator('link[rel="manifest"]').getAttribute("href");
  const res = await page.request.get(manifest ?? "");
  expect((await res.json()).display).toBe("standalone");

  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // now controlled by the worker
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator(".preview .content > svg").first()).toBeVisible();
  // Layout (ELK, in the worker) and the bundled icon packs come from the cache too.
  await page.getByRole("button", { name: "Examples", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Examples" })
    .getByRole("button", { name: "Icon packs" })
    .click();
  await expect(page.locator('.preview [data-id="github"]').first()).toBeVisible();
  await expect(page.getByTestId("status")).toContainText("No problems");
  await expect(page.locator('.preview symbol[viewBox="0 0 448 512"]')).toHaveCount(1);
  await context.setOffline(false);
});
