import { test, expect } from "@playwright/test";

test("import first, find evidence and copy the current format", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("Local engine ready")).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(0);
  await page.getByRole("button", { name: "Terminal", exact: true }).click();
  const output = page.locator(".output");
  await expect(output).toContainText("Port 5173");
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  await page.getByRole("button", { name: "Copy line r5" }).click();
  expect(await clipboard()).toContain("Port 5173");
  await tab("Text").click();
  await page.getByText("Copy text", { exact: true }).click();
  // Windows clipboard text uses CRLF, unlike the DOM.
  expect((await clipboard()).replaceAll("\r\n", "\n")).toBe(
    await output.locator("pre").textContent(),
  );
  await tab("JSON").click();
  await page.getByText("Copy JSON", { exact: true }).click();
  const doc = JSON.parse(await clipboard());
  expect(doc.name).toBe("terminal.png");
  await tab("Regions").click();
  await page.getByText("Copy regions", { exact: true }).click();
  expect(JSON.parse(await clipboard())).toEqual(doc.regions);
  await page.keyboard.press("Control+f");
  const query = page.getByPlaceholder("Search recognized text…");
  await expect(query).toBeFocused();
  await query.fill("not-a-present-keyword");
  await query.press("Enter");
  await expect(output).toContainText("No matching regions");
  await expect(output).not.toContainText("5173");
  await query.fill("port 5173");
  await query.press("Enter");
  await expect(output).toContainText("Error: Port 5173");
  await query.press("Escape");
  await expect(query).toHaveValue("");
  await page.getByTitle("Remove from workspace").click();
  await page.getByRole("button", { name: "Recent: terminal.png" }).click();
  await expect(output).toContainText("Port 5173");
  await page.getByRole("button", { name: "History", exact: true }).click();
  await page.getByPlaceholder("Search files or text").fill("terminal");
  await expect(
    page.getByRole("button", { name: "Clear history", exact: true }),
  ).toBeDisabled();
  await page.getByTitle("Clear search").click();
  await expect(
    page.getByRole("button", { name: "Clear history", exact: true }),
  ).toBeEnabled();
});

test("settings validate, retain drafts across pages and allow discard", async ({
  page,
}) => {
  await page.goto("/");
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  await settings.click();
  const save = page.getByRole("button", { name: "Save settings" });
  const retention = page.getByRole("spinbutton", { name: /Retention/ });
  const original = await retention.inputValue();
  await expect(save).toBeDisabled();
  await retention.fill("721");
  await expect(save).toBeDisabled();
  await expect(page.getByRole("alert")).toContainText("720");
  await retention.fill("48");
  await page.getByRole("button", { name: "Workspace", exact: true }).click();
  await settings.click();
  await expect(retention).toHaveValue("48");
  await page.getByRole("button", { name: "Discard changes" }).click();
  await expect(retention).toHaveValue(original);
  await expect(save).toBeDisabled();
});

test("small and narrow layouts keep import and result controls in bounds", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("Local engine ready")).toBeVisible();
  for (const width of [930, 390]) {
    await page.setViewportSize({ width, height: 680 });
    await expect(
      page.getByRole("button", { name: "Import image", exact: true }),
    ).toBeInViewport();
    await page.getByRole("button", { name: "Terminal", exact: true }).click();
    await expect(page.locator(".output")).toContainText("Port 5173");
    for (const selector of [
      ".sidebar",
      ".workspace",
      ".viewer-tools",
      ".copybar",
      ".filebar",
      ".inspect",
    ]) {
      const size = await page
        .locator(selector)
        .evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(size, selector).toBeLessThanOrEqual(1);
    }
    await page.getByTitle("Remove from workspace").click();
  }
});
