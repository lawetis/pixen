import { test, expect, type Page } from "@playwright/test";
import en from "../src/locales/en.json" with { type: "json" };
import zh from "../src/locales/zh-CN.json" with { type: "json" };
import ja from "../src/locales/ja.json" with { type: "json" };

async function choose(page: Page, name: string) {
  await expect(page.locator("header .language-picker")).toHaveCount(0);
  await page.locator(".settings .language-picker").click();
  const choices = page.getByRole("menuitemradio");
  await expect(choices).toHaveText(["English", "简体中文", "日本語"]);
  await page.getByRole("menuitemradio", { name, exact: true }).click();
}
test("catalogs have the same keys and placeholders", () => {
  for (const other of [zh, ja]) {
    expect(Object.keys(other).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(other[key].trim()).not.toBe("");
      expect(other[key].match(/\{\w+\}/g)).toEqual(en[key].match(/\{\w+\}/g));
    }
  }
});
test("English on first use, settings-only switch, restored language, live errors", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByText("Local engine ready")).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/[\p{Script=Han}]/u);
  await expect(page.locator(".language-picker")).toHaveCount(0);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.locator(".settings")).not.toContainText(
    /[\p{Script=Han}]/u,
  );
  await page.screenshot({ path: "test-results/settings-en.png" });
  await page.locator(".language-picker").click();
  await expect(
    page.getByRole("menuitemradio", { name: "English" }),
  ).toHaveAttribute("aria-checked", "true");
  await page.screenshot({
    path: "test-results/language-menu.png",
    animations: "disabled",
  });
  await page.getByRole("menuitemradio", { name: "日本語" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "ja");
  await expect(page.getByText("キャッシュとプライバシー")).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "ja");
  await expect(page.getByText("ローカルエンジン準備完了")).toBeVisible();
  await expect(page.getByText("ここに画像をドロップ")).toBeVisible();
  await page.setViewportSize({ width: 930, height: 630 });
  await page.screenshot({ path: "test-results/ja-compact.png" });
  await page.locator('input[type="file"]').setInputFiles({
    name: "bad.png",
    mimeType: "image/png",
    buffer: Buffer.from("invalid"),
  });
  await expect(page.getByText(ja.invalidImage)).toBeVisible();
  await page.getByRole("button", { name: "設定", exact: true }).click();
  await choose(page, "简体中文");
  await page.getByRole("button", { name: "工作台", exact: true }).click();
  await expect(page.getByText(zh.invalidImage)).toBeVisible();
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await choose(page, "English");
  await page.getByRole("button", { name: "Workspace", exact: true }).click();
  await expect(page.getByText(en.invalidImage)).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog")).toContainText(
    "Cancel analysis or clear selection",
  );
});
test("settings remain accessible without the OCR service", async ({ page }) => {
  await page.route("**/__pixen", (r) => r.fulfill({ status: 503 }));
  await page.goto("/");
  await expect(page.getByText(en.serviceFailed)).toBeVisible();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await choose(page, "日本語");
  await expect(page.getByText(ja.serviceFailed)).toBeVisible();
  await expect(page.getByText(ja.retry)).toBeVisible();
});
test("switching language keeps the OCR and current tab", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText(en.ready)).toBeVisible();
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await expect(page.locator(".output")).toContainText("总访问量");
  await page.getByRole("tab", { name: "Text", exact: true }).click();
  await expect(page.locator(".output pre")).toContainText("总访问量");
  const original = await page.locator(".output pre").innerText();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await choose(page, "日本語");
  await page
    .getByRole("button", { name: "ワークスペース", exact: true })
    .click();
  await expect(page.getByRole("tab", { name: "テキスト" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.locator(".output pre")).toHaveText(original);
  await page.getByRole("button", { name: "履歴", exact: true }).click();
  await expect(
    page.getByRole("button", { name: /^dashboard\.png/ }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: ja.clearHistory, exact: true })
    .click();
  await expect(page.getByRole("alertdialog")).toContainText(ja.clearTitle);
  await page.getByRole("button", { name: "削除", exact: true }).click();
  await expect(page.getByText(ja.noHistory)).toBeVisible();
});

test("invalid preference falls back to English and changing language keeps settings edits", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("pixen.locale", "invalid"));
  await page.reload();
  await expect(page.getByText(en.ready)).toBeVisible();
  await page.getByRole("button", { name: en.settings, exact: true }).click();
  const retention = page.getByRole("spinbutton", { name: /Retention/ });
  await retention.fill("48");
  await choose(page, "简体中文");
  await expect(
    page.getByRole("spinbutton", {
      name: new RegExp(zh.retention.split("（")[0]),
    }),
  ).toHaveValue("48");
  await page.reload();
  await expect(page.getByText(zh.ready)).toBeVisible();
  await page.getByRole("button", { name: zh.settings, exact: true }).click();
  await choose(page, "English");
  await page.reload();
  await expect(page.getByText(en.ready)).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});
