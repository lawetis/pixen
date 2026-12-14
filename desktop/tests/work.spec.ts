import { test, expect } from "@playwright/test";
test("terminal → evidence → history", async ({ page }) => {
  page.on("pageerror", (e) => console.error(e));
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text());
  });
  await page.goto("/");
  await expect(page.getByText("Local engine ready")).toBeVisible();
  await page.screenshot({ path: "test-results/work.png" });
  await page.getByRole("button", { name: "Terminal" }).click();
  await expect(page.getByText(/Error: Port 5173/)).toBeVisible();
  await page.screenshot({ path: "test-results/result.png" });
  await page.getByText("Copy Markdown").click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    "5173",
  );
  await page.getByRole("tab", { name: "Regions" }).click();
  await page.getByText(/Error: Port 5173/).click();
  await expect(page.locator(".selection")).toContainText("r5");
  await page.keyboard.press("Escape");
  await page.getByTitle("Draw selection").click();
  const rect = (await page.locator(".frame").boundingBox())!;
  await page.mouse.move(rect.x + 12, rect.y + 12);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2, {
    steps: 3,
  });
  await page.mouse.up();
  await expect(page.locator(".selection")).toContainText("Selection");
  await page.getByText("History").click();
  await expect(page.locator(".record")).toContainText("terminal.png");
  await page.getByTitle("Delete entry").click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("No history yet")).toBeVisible();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByText("Check environment").click();
  await expect(page.locator(".versions")).toContainText("onnxruntime");
});
