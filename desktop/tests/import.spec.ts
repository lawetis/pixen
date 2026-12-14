import { test, expect } from "@playwright/test";

test("validation, settings, cache and partial success", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Language: English" }).click();
  await page.getByRole("menuitemradio", { name: "简体中文" }).click();
  await page.getByRole("button", { name: "工作台", exact: true }).click();
  await expect(page.getByText("本地引擎就绪")).toBeVisible();
  await page.setViewportSize({ width: 980, height: 660 });
  const file = page.locator('input[type="file"]');
  await file.setInputFiles({
    name: "broken.png",
    mimeType: "image/png",
    buffer: Buffer.from("bad"),
  });
  await expect(page.getByText(/请使用有效/)).toBeVisible();
  await page.getByText("关闭", { exact: true }).click();
  await file.setInputFiles("public/samples/dashboard.png");
  await expect(page.getByText("总访问量", { exact: true })).toBeVisible();
  await page.getByPlaceholder("按关键词查找原文…").fill("总访问量");
  await page.getByPlaceholder("按关键词查找原文…").press("Enter");
  await expect(page.getByText("相关原文")).toBeVisible();
  await expect(page.getByText("2883")).toBeVisible();
  await page.getByRole("tab", { name: "JSON" }).click();
  await expect(page.locator(".output pre")).toContainText("schema_version");
  await page.getByTitle("移出工作台").click();
  await page.getByText("网页界面").click();
  await expect(page.getByText("缓存命中")).toBeVisible();
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("switch").nth(1).click();
  await page.getByText("保存设置").click();
  await expect(page.getByText("设置已保存")).toBeVisible();
  await page.reload();
  await expect(page.getByText("本地引擎就绪")).toBeVisible();
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await expect(page.getByRole("switch").nth(1)).toBeChecked();
  await page.getByText("历史记录").click();
  await page.getByText("清空历史").click();
  await page.getByText("确认删除").click();
  await expect(page.getByText("还没有历史记录")).toBeVisible();
});
