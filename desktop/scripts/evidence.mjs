// Synthetic inputs, with deliberate distractors and clipped glyphs. Run from desktop/.
import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const bench = process.argv.includes("--benchmark");
const folder = bench ? "../benchmarks/generated/v03" : "../examples";
await mkdir(folder, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.PIXEN_BROWSER || "msedge",
});
const page = await browser.newPage({
  viewport: bench
    ? { width: 1920, height: 1080 }
    : { width: 1130, height: 590 },
});
const rows = [];
const failures = [
  "EADDRINUSE",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EACCES",
  "ECONNRESET",
];
const services = [
  "Aurora",
  "Bridge",
  "Cobalt",
  "Delta",
  "Echo",
  "Falcon",
  "Glacier",
  "Harbor",
  "Ivory",
  "Jupiter",
];
async function draw(kind, i, dark, lines, tasks) {
  const name = kind + (bench ? "-" + String(i).padStart(2, "0") : "") + ".png";
  await page.setContent(
    `<!doctype html><body style="margin:0;background:${dark ? "#141923" : "#f3f6fb"}; color:${dark ? "#e8f0ff" : "#142336"};font:26px Arial,'Microsoft YaHei'">` +
      lines
        .map(
          ([y, text, color, x = 48], id) =>
            `<div id="L${id}" style="position:absolute;white-space:pre;left:${x}px;top:${y}px;line-height:40px;color:${color || "inherit"}">${text}</div>`,
        )
        .join(""),
  );
  const data = await page.screenshot({ path: folder + "/" + name });
  if (bench)
    rows.push({
      path: name,
      kind,
      split: i < 6 ? "dev" : "heldout",
      sha256: createHash("sha256").update(data).digest("hex"),
      tasks: await Promise.all(
        tasks.map(async ([question, expected, index]) => {
          const box =
            index === null
              ? null
              : await page.locator("#L" + index).boundingBox();
          return {
            question,
            expected,
            box: box && [
              box.x,
              box.y,
              Math.ceil(box.x + box.width),
              box.y + box.height,
            ],
          };
        }),
      ),
    });
}
try {
  if (!bench) {
    await draw("terminal", 0, true, [
      [30, "$ npm run dev", "#86f1c4"],
      [102, "warning  Outdated browser data", "#f3c976"],
      [145, "Run the update script to refresh the local cache."],
      [220, "warning  Deprecated package version", "#f3c976"],
      [263, "The legacy adapter will be removed in the next release."],
      [339, "warning  Slow dependency scan", "#f3c976"],
      [382, "Consider enabling incremental builds."],
      [
        480,
        "listen EADDRINUSE: address already in use 127.0.0.1:4173",
        "#ff938c",
      ],
    ]);
    await draw("settings", 0, false, [
      [35, "项目设置"],
      [125, "通知设置", "#2659be"],
      [189, "保存", "#15644c", 57],
      [335, "网络设置", "#2659be"],
      [399, "保存", "#15644c", 57],
    ]);
    await draw("clipped", 0, false, [
      [55, "Build history"],
      [202, "Deployment ID: BX-1849205763", null, 846],
    ]);
  } else {
    for (let i = 0; i < 10; i++) {
      const name = services[i],
        code = failures[i % 5],
        port = 8100 + 17 * i,
        shift = (i % 4) * 22;
      const other = services[(i + 3) % 10],
        headline = 180 + shift;
      const noise = Array.from({ length: 8 }, (_, n) => [
        200 + n * 65,
        "warning  Optional asset " + (n + 3) + " not found in build cache",
      ]);
      await draw(
        "terminal",
        i,
        true,
        [
          [36, "$ npm run start"],
          [100, "Profiler port: 9229"],
          ...noise,
          [780 + shift, "Error: " + code + " at 127.0.0.1:" + port],
          [920, "Process finished with exit code 1"],
        ],
        [
          ["What is the error code?", code, 10],
          ["报错的端口是什么？", String(port), 10],
        ],
      );
      await draw(
        "editor",
        i,
        i % 2 === 0,
        [
          [40, "config.ts"],
          [headline, "export const serviceName = '" + name + "';"],
          [headline + 65, "const retryLimit = " + (12 + i) + ";"],
          [headline + 130, "const backupName = '" + other + "';"],
          [headline + 195, "const timeoutMs = " + (1000 + i) + ";"],
          [headline + 260, "const logLevel = 'info';"],
          [headline + 325, "const region = 'eu-west';"],
          [headline + 390, "const cacheSize = 128;"],
          [headline + 455, "const retryDelay = 250;"],
          [headline + 520, "export default serviceName;"],
        ],
        [
          ["What is serviceName?", name, 1],
          ["retryLimit 是多少？", String(12 + i), 2],
        ],
      );
      await draw(
        "settings",
        i,
        false,
        [
          [40, "Settings"],
          [headline, "Account"],
          [headline + 61, "Owner: " + other],
          [headline + 121, "Save"],
          [headline + 278, "Network"],
          [headline + 340, "Proxy host: " + name],
          [headline + 400, "Save"],
          [headline + 514, "Diagnostics"],
          [headline + 579, "Logging: verbose"],
        ],
        [
          ["Where is Save under Network?", "Save", 6],
          i % 2
            ? ["Which Save button is disabled?", null, null]
            : ["What is the proxy host?", name, 5],
        ],
      );
    }
    await writeFile(
      folder + "/cases.json",
      JSON.stringify(rows, null, 2) + "\n",
    );
  }
} finally {
  await browser.close();
}
