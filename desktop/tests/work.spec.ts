import { test, expect } from "@playwright/test";
test("terminal → evidence → history", async ({ page }) => {
  page.on("pageerror", (e) => console.error(e));
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text());
  });
  await page.goto("/");
  await expect(page.getByText("本地引擎就绪")).toBeVisible();
  await page.screenshot({ path: "test-results/work.png" });
  await page.getByRole("button", { name: "终端日志" }).click();
  await expect(page.getByText(/Error: Port 5173/)).toBeVisible();
  await page.screenshot({ path: "test-results/result.png" });
  await page.getByText("复制 Markdown").click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    "5173",
  );
  await page.getByRole("tab", { name: "区域" }).click();
  await page.getByText(/Error: Port 5173/).click();
  await expect(page.locator(".selection")).toContainText("r5");
  await page.keyboard.press("Escape");
  await page.getByTitle("框选区域").click();
  const rect = (await page.locator(".frame").boundingBox())!;
  await page.mouse.move(rect.x + 12, rect.y + 12);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2, {
    steps: 3,
  });
  await page.mouse.up();
  await expect(page.locator(".selection")).toContainText("框选");
  await page.getByText("历史记录").click();
  await expect(page.locator(".record")).toContainText("terminal.png");
  await page.getByTitle("删除记录").click();
  await page.getByText("确认删除").click();
  await expect(page.getByText("还没有历史记录")).toBeVisible();
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByText("环境检测").click();
  await expect(page.locator(".versions")).toContainText("onnxruntime");
});
