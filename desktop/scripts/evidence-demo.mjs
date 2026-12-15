// Render a walkthrough from a real CLI response. Run from desktop/ with ffmpeg on PATH.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";

const file = "../examples/terminal.png";
const folder = "../benchmarks/generated/demo";
await mkdir(folder, { recursive: true });
const exe =
  process.platform === "win32"
    ? "../.venv/Scripts/pixen.exe"
    : "../.venv/bin/pixen";
const question = "What error and port are blocking startup?";
const result = JSON.parse(
  execFileSync(
    resolve(exe),
    ["extract", file, "--question", question, "--json"],
    { windowsHide: true, encoding: "utf8" },
  ),
);
const line = result.evidence[0];
const [, code, port] = line.text.match(/listen ([A-Z]+):.+:(\d+)$/);
const [x, y, r, b] = line.bbox;
const src = (await readFile(file)).toString("base64");
const browser = await chromium.launch({
  channel: process.env.PIXEN_BROWSER || "msedge",
});
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 530 },
  });
  await page.setContent(`<style>
  *{box-sizing:border-box}body{margin:0;padding:38px 44px;background:#f1f6f4;color:#162b27;font:19px Arial,sans-serif}
  header,main,.head{display:flex;align-items:center}header{gap:22px;margin-bottom:34px}header strong{font-size:32px;letter-spacing:-1.5px;padding-right:24px;border-right:1px solid #c1d2cb}
  header strong i{color:#129965;font-style:normal}header span{font-size:26px;letter-spacing:-.7px}
  main{gap:24px;align-items:stretch}.term,section{border-radius:16px;overflow:hidden;background:#141923}.term{width:678px}
  .head{height:50px;padding-left:22px;color:#b7c3da;background:#212a39;font:16px Consolas;gap:15px}
  .dots{color:#9caac2;letter-spacing:4px;font-size:14px}.source{position:relative}img{display:block;width:100%}
  .box{opacity:0;position:absolute;border:2px solid #55efab;border-radius:6px;background:#59f7b014}
  .box b{font: bold 16px Consolas;background:#55efab;color:#162b27;position:absolute;bottom:100%;left:10px;padding:3px 10px;border-radius:4px 4px 0 0}
  section{flex:1;background:white;border:1px solid #d7e3dc;padding:30px;position:relative}.label{font:bold 15px Arial;letter-spacing:1.7px;color:#148052}
  #quote{font:19px/1.52 Consolas;margin:23px 0 17px;overflow-wrap:anywhere;min-height:88px}#coords{font:16px Consolas;color:#49575c}
  #answer{position:absolute;bottom:29px;left:30px;right:30px;border-top:1px solid #e6ece9;padding-top:24px}
  #answer strong{display:block;margin-top:12px;font:bold 29px Consolas;letter-spacing:-.6px}#waiting{color:#64756e;font-size:19px;position:absolute;top:98px}
  [data-step="0"] #read,[data-step="0"] #answer,[data-step="1"] #answer{visibility:hidden}
  body:not([data-step="0"]) .box{opacity:1}body:not([data-step="0"]) #waiting{display:none}
  </style><header><strong>Pixen<i>.</i></strong><span>${question}</span></header>
  <main><div class="term"><div class="head"><span class="dots">●●●</span>terminal.png</div><div class="source"><img src="data:image/png;base64,${src}">
  <div class="box" style="left:${x * 0.6 - 8}px;top:${y * 0.6 - 7}px;width:${(r - x) * 0.6 + 16}px;height:${(b - y) * 0.6 + 14}px"><b></b></div></div></div>
  <section><div class="label">SCREENSHOT EVIDENCE</div><div id="waiting">Reading terminal.png locally…</div>
  <div id="read"><div id="quote"></div><div id="coords"></div></div>
  <div id="answer"><div class="label">EXAMPLE ANSWER</div><strong></strong></div></section></main>`);
  await page
    .locator(".box b")
    .evaluate((e, t) => (e.textContent = t), line.region_id);
  await page
    .locator("#quote")
    .evaluate((e, t) => (e.textContent = t), line.text);
  await page
    .locator("#coords")
    .evaluate(
      (e, t) => (e.textContent = t),
      line.region_id + "  ·  [" + line.bbox.join(", ") + "]",
    );
  await page
    .locator("#answer strong")
    .evaluate((e, t) => (e.textContent = t), code + " / " + port);
  for (const i of [0, 1, 2]) {
    await page.evaluate((n) => (document.body.dataset.step = n), i);
    await page.screenshot({ path: folder + "/frame" + i + ".png" });
  }
} finally {
  await browser.close();
}
execFileSync(
  "ffmpeg",
  [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-framerate",
    "1/2",
    "-i",
    folder + "/frame%d.png",
    "-filter_complex",
    "[0:v]split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=none",
    "-loop",
    "0",
    "-final_delay",
    "390",
    "../docs/evidence.gif",
  ],
  { windowsHide: true },
);
