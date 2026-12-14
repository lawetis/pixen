import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
const browser = await chromium.launch({
  channel: process.env.PIXEN_BROWSER || "msedge",
});
const page = await browser.newPage({ viewport: { width: 960, height: 564 } });
const all = process.argv.includes("--benchmark");
const folder = all ? "../benchmarks/generated" : "public/samples";
await mkdir(folder, { recursive: true });
const labels = [];
for (let i = 0; i < (all ? 100 : 3); i++) {
  const port = 5173 + i,
    name = ["Orchid", "Birch", "Maple", "Cedar", "Spruce"][
      Math.floor(i / 5) % 5
    ],
    value = 2846 + 37 * i;
  const samples = [
    [
      "terminal",
      "#171b24",
      "#dce3f2",
      `<header>Terminal &nbsp; / &nbsp; dev</header>
 <div class="term"><span style="color:#68e3a7">$</span> npm run dev<br><br>
 &gt; ${name.toLowerCase()}@1.0.0 dev<br>&gt; vite --strictPort<br><br>
 <b style="color:#ff887f">Error: Port ${port} is already in use</b><br>
 &nbsp;&nbsp;at Server.onError (server.js:185:12)<br>
 &nbsp;&nbsp;at Server.emit (node:events:518:28)<br><br>
 <span style="color:#a2adc2">Process exited with code 1</span></div>`,
      ["Which port?", port],
      ["What failed?", "Error"],
    ],
    [
      "dashboard",
      "#f5f7fc",
      "#141c30",
      `<main><b style="color:#525ce9">◆ &nbsp;${name}</b> &emsp; Dashboard &emsp; Analytics &emsp; Settings</main>
 <section><h2>项目概览</h2><div style="display:flex;gap:24px"><article>总访问量<h2>${value}</h2></article><article>活跃用户<h2>1,208</h2></article><article>转化率<h2>4.7%</h2></article></div>
 <article style="margin-top:25px">流量趋势<div style="display:flex;align-items:end;gap:19px;height:136px">${Array.from({ length: 20 }, (_, j) => '<i style="background:#6976ef;border-radius:5px;width:21px;height:' + (40 + ((i + j * 43) % 92)) + 'px"></i>').join("")}</div></article></section>`,
      ["总访问量是多少？", value],
      ["品牌名称", name],
    ],
    [
      "code",
      "#202334",
      "#e4e8ff",
      `<header>src / config.ts</header><div class="term"><span style="color:#d49aff">export interface</span> <span style="color:#75c3ff">${name}Config</span> {<br> &nbsp; port: number;<br> &nbsp; debug: boolean;<br>}<br><br>
 <span style="color:#d49aff">export const</span> config: ${name}Config = {<br> &nbsp; port: <span style="color:#ffaa80">${port}</span>,<br> &nbsp; debug: <span style="color:#ffaa80">true</span>,<br>};<br><br>
 <span style="color:#82daac">// 本地开发环境</span></div>`,
      ["What port?", port],
      ["debug enabled?", "true"],
    ],
    [
      "document",
      "#fffef9",
      "#263038",
      `<section><h1>${name} / 开发周报</h1>项目编号：${value}<hr><h3>本周进展</h3>完成桌面客户端灰度测试，修复了数据导出的问题。<h3>下周计划</h3>更新开发手册，并进行离线测试。负责人：李明。</section>`,
      ["项目编号", value],
      ["负责人是谁", "李明"],
    ],
    [
      "table",
      "#fff",
      "#263038",
      `<section><h1>${name} · Inventory</h1><main>Product　　 Stock　　 Unit</main><main>Keyboard　　 ${value}　　 PC</main><main>Monitor　　 315　　 PC</main></section>`,
      ["Keyboard stock?", value],
      ["Monitor stock?", 315],
    ],
  ];
  const [kind, bg, fg, markup, ...qa] = samples[i % 5];
  await page.setContent(
    `<style>body{margin:0;background:${bg};color:${fg};font:25px 'Segoe UI','Microsoft YaHei'}header{background:#ffffff0e;color:#bdc7dd;text-align:center;line-height:60px;font-size:21px}header:before{content:'🔴 🟡 🟢';position:absolute;left:20px;font-size:15px}.term{font:25px/1.45 Consolas,monospace;padding:32px 40px}main{padding:22px 42px;background:white;border-bottom:1px solid #ddd}section{padding:4px 42px}article{background:white;padding:22px 28px;border-radius:14px;flex:1;color:#636b83;font-size:21px;border:1px solid #e4e8f2}article h2{margin:10px 0 0;font:600 38px 'Segoe UI';color:#1c2334}</style>${markup}`,
  );
  const path = kind + (all ? i : "") + ".png";
  await page.screenshot({ path: folder + "/" + path });
  labels.push({ kind, path, qa });
}
if (all)
  await writeFile(folder + "/labels.json", JSON.stringify(labels, null, 2));
await browser.close();
