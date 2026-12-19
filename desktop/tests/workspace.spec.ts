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

test("evidence: bilingual question, coordinates, clipboard and unknowns", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("Local engine ready")).toBeVisible();
  await page
    .locator('input[type="file"]')
    .setInputFiles("../examples/terminal.png");
  await page.getByRole("tab", { name: "Evidence" }).click();
  const question = page.getByRole("textbox", { name: /Ask about text/ });
  await question.fill("阻塞错误和端口是什么？");
  await question.press("Enter");
  const row = page.locator(".evidence-row");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("EADDRINUSE");
  await row.click();
  await expect(page.locator(".region[aria-pressed=true]")).toHaveCount(1);
  await page.mouse.move(0, 0);
  await page.screenshot({
    path: "test-results/evidence.png",
    animations: "disabled",
  });
  const copy = page.getByRole("button", { name: "Copy evidence" });
  await copy.click();
  const result = JSON.parse(
    await page.evaluate(() => navigator.clipboard.readText()),
  );
  expect(result.ocr).toHaveLength(1);
  const [id, box, text] = result.ocr[0];
  expect(text).toContain("4173");
  expect(box).toHaveLength(4);
  await expect(page.locator(".region[aria-pressed=true]")).toHaveAttribute(
    "title",
    id + " · " + text,
  );
  const plain = page.getByRole("button", { name: /Copy matching text/ });
  await plain.click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
  await page.getByRole("button", { name: "Reread region " + id }).click();
  await expect(page.locator(".crop-preview")).toBeVisible();
  await expect(page.locator(".evidence-crop")).toContainText("4173");
  await page.getByRole("button", { name: "Copy reread JSON" }).click();
  const rereadJson = JSON.parse(
    await page.evaluate(() => navigator.clipboard.readText()),
  );
  expect(rereadJson.ocr).toHaveLength(1);
  expect(rereadJson.crop).toHaveLength(1);
  await question.fill("Error on port 9999?");
  await expect(plain).toBeDisabled();
  await expect(copy).toBeDisabled();
  await question.press("Enter");
  await expect(page.getByText("No matching regions")).toBeVisible();
  await expect(row).toHaveCount(0);
  await expect(plain).toHaveCount(0);
  await expect(copy).toBeDisabled();
  await question.press("Escape");
  await expect(page.getByText("Region index")).toBeVisible();
  await page.getByRole("combobox", { name: "Token budget" }).click();
  await page.getByRole("option", { name: "128 tokens" }).click();
  await expect(page.getByText(/Some lines exceed/)).toBeVisible();
  await expect(plain).toHaveCount(0);
  await page.setViewportSize({ width: 930, height: 630 });
  for (const selector of [
    ".evidence-pane",
    ".results [role=tablist]",
    ".copybar",
  ]) {
    expect(
      await page
        .locator(selector)
        .evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
  }
});
