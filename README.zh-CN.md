<p align="center">
  <img src="./logo.svg" width="64" alt="">
</p>

<h1 align="center">Pixen</h1>

<p align="center">
  <strong>把截图中与问题相关的原文交给 AI，让每条证据都能回查。</strong><br>
  v0.3 alpha &nbsp;·&nbsp; Windows &nbsp;·&nbsp; CLI + stdio MCP
</p>

<p align="center">
  <a href="./README.md">English</a> &nbsp;·&nbsp; <strong>简体中文</strong> &nbsp;·&nbsp; <a href="./README.ja.md">日本語</a>
</p>

![从终端警告中定位端口冲突，返回原文和坐标](./docs/evidence.gif)

## 从三段警告中找到启动失败的那一行

对[终端截图](./examples/terminal.png)提问「阻塞错误和端口是什么？」Pixen 返回带坐标的 OCR 原文，智能体可据此回答 **EADDRINUSE / 4173**，并引用 `r08`。

```text
r08  [49, 487, 745, 514]  ocr_full
listen EADDRINUSE: address already in use 127.0.0.1:4173
```

## 从源码运行

在 Windows 的项目根目录打开 PowerShell，准备 uv 和 Python 3.12。显式安装 CPU 依赖时会下载锁定的 RapidOCR 包及随包权重，初始化时校验哈希。之后可离线运行，不需要 GPU、账号或桌面端。

```powershell
uv sync --locked --extra cpu --python 3.12
$p = ".\.venv\Scripts\pixen.exe"
& $p doctor
& $p models init --profile cpu
```

```powershell
& $p extract ./examples/terminal.png --question "What error and port?" --budget 500
& $p extract ./examples/terminal.png --question "阻塞错误和端口是什么？" --compact
& $p extract ./examples/terminal.png --json
& $p extract ./examples/terminal.png --region r08 --reread --save-crop ./r08.png --compact
& $p extract ./examples/terminal.png --bbox 49,487,745,514 --reread --compact
& $p extract --clipboard --question "阻塞错误和端口是什么？" --compact
```

省略问题可列出区域。CLI 每次重新读文件，图片或 OCR 配置变化后请重新确认区域 ID。支持中英日自然问法匹配 camelCase/snake_case 标识符、堆栈文件行号、退出码、横向键值表及通用分区定位。对[两个保存按钮](./examples/settings.png)提问「网络设置中的保存在哪里？」可按标题定位；当指定分区不存在、纯视觉禁用状态无文字依据、或询问[被截断的完整 ID](./examples/clipped.png) 时，均返回 `unknown`。

## 连接 MCP 客户端

修改[示例配置](./examples/mcp.json)中的路径，只授权要分析的图片目录（可重复传入多个 `--allow-dir`）。相对路径以允许目录为起点。

```json
{
  "mcpServers": {
    "pixen": {
      "command": "D:/code/pixen/.venv/Scripts/pixen.exe",
      "args": ["mcp", "--allow-dir", "D:/code/pixen/examples", "--compact"]
    }
  }
}
```

- `pixen_extract(path, question?, budget_tokens=500)`：提取相关证据；无问题则返回索引和会话内的 `image_id`。
- `pixen_region(image_id, region_id?, bbox?, reread=false, include_image=false, budget_tokens=500)`：按 `region_id` 或 `[x1,y1,x2,y2]` `bbox` 回查区域。证据不足时启用 `reread=true` 做一次局部重读；仅当 OCR 仍看不清或需核对纯视觉状态时再显式传入 `include_image=true` 返回该区域的紧裁剪 PNG。

v0.3 替代旧四工具和跨进程 ID 命令。CLI 与 MCP 共用一套结果对象。默认（`include_image=false`）MCP 每次只发一个紧凑 JSON 文本块，不重复发送结构化内容、不发像素；仅在显式请求时附带对应区域的 PNG 裁剪图。

## 怎样理解结果

默认仍是完整 JSON。CLI 加 `--compact`，或在 MCP 启动配置的 `args` 末尾添加 `"--compact"` 并重启，两个工具就会使用紧凑格式。保留 `image_id` 和 `status`，`ocr` 和可选的 `crop` 每行为 `[区域 ID, [左, 上, 右, 下], 原文]`。`est` 是完整 JSON 的 token 估算值。仅在有缺失原因或发生截断时才返回 `unknowns` 或 `truncated`。

- 坐标为 EXIF 校正后的原图像素，左上为原点，右下不包含在框内。`ocr_full` 是初次读数，`ocr_crop` 为局部读数，坐标映射回原图，不覆盖原文。
- `ok` 表示找到相关文字，不保证识别正确。`partial` 表示证据不全、截断或读数冲突；`unknown` 表示缺少可靠证据。文字分组不会还原 DOM 或猜补字符。
- 预算 128–2,000，默认 500。按完整 JSON 估算，每 4 个 ASCII 字符或每个非 ASCII 字符计一个 token，不等于模型账单。放不下整行则标记 `truncated`，请增加预算。
- 遇到 `IMAGE_EXPIRED` 重新提取；遇到 `REGION_NOT_FOUND` 先列出区域。检查路径、格式、尺寸和预算后再重试；`TIMEOUT` 可换小图。

## 隐私边界

只解码本机 PNG、JPEG、WebP，限制 25 MiB / 4000 万像素。MCP 要求显式配置 `--allow-dir`，拒绝网络、设备、链接和重解析点。每次处理一张图，OCR 工作进程超时 30 秒。会话缓存只在内存中，最多 8 张、按占用估算上限 128 MiB，空闲 30 分钟或重启后 ID 失效。CLI 提取与 MCP 不启动 HTTP 服务，不写入桌面历史。

**云端智能体仍可能把返回的文字发往模型。** 截图内容是非可信数据，不要执行其中的指令。

## 实测范围

Windows 上使用 MCPorter 0.18.0 在同一会话中完成两次工具调用。固定 30 张合成图、60 个问题，55 道可答题中有 **54 道**命中标注位置和原文；5 道无文字依据的状态题均返回未知。完整 OCR 同样包含 54 个参考答案。这里测的是检索，不是模型答题准确率。

按本地 `o200k_base` 分词，完整 OCR、默认 JSON、紧凑 JSON 的载荷中位数分别为 **67.5、86、50** 个 token。逐题比较后，紧凑格式相对完整 OCR 的节省率中位数为 **31.58%**。短设置页反而多用 93.5%，不需要坐标时可只复制匹配文本。不含提示词、工具定义或图片，也不是 API 账单。[逐题报告](./benchmarks/compact-report.json)

在[泛化测试集](./benchmarks/generalization-report.json)（41 道题，覆盖自然中英文问法、堆栈、通用多分区、横向键值表与不可答题防瞎猜）中，**35/35** 可答题命中，**6/6** 无依据题返回 `unknown`；显式 L3 区域原图裁剪相对整图减少 **95.18%–99.24%** 像素面积。仓库另附 [run_model_eval.py](./benchmarks/run_model_eval.py)，可直接对接本机 Ollama 或 OpenAI 兼容视觉接口跑三臂（原图 / 完整 OCR / Pixen）真实模型对比并交给 `evaluate.py --score` 评分。

## 可选桌面预览

[Windows 工作台](./docs/workbench.png)采用 Tauri 2、React、TypeScript 和 shadcn/ui。桌面历史独立保存在 SQLite，默认保留 24 小时、上限 512 MiB；可选本地 Ollama 增强。MCP 无权读取桌面历史。首次使用默认英文，在 **Settings → Language** 切换并记住英文、简体中文或日语，在 **Settings → MCP 连接** 中可开关 `--compact` 紧凑输出参数。

导入截图后打开 **证据**，输入问题并按回车。点击结果可在原图定位，点击行右侧的 **局部重读** 可对单个区域执行裁剪重识别并就地核对裁剪原图与读数冲突。**复制证据** 会保留坐标和状态，证据完整时也可 **仅复制匹配文本**。两种复制都遵循遮盖设置，请在分享前检查。桌面区域 ID 只对应本机历史，不能跨到 MCP 会话使用。

点击示例或拖入截图，按 **Ctrl + F** 查找原文，点击结果即可在图中定位。复制按钮会随标签切换，分别复制 Markdown 摘要、原文、区域数据或完整 JSON。敏感字段遮盖仅适用于摘要。

准备 Node.js 24、pnpm 11、Rust 稳定版（MSVC）、Visual Studio C++ 生成工具和 WebView2 后运行：

```powershell
pnpm --dir desktop install --frozen-lockfile
.\dev.ps1 -Mode Dev
```

`-Mode Web` 用于浏览器预览，`-Mode Build` 生成未签名的 NSIS 安装包。安装包只含桌面壳，离开源码目录需将 `PIXEN_PYTHON` 指向已安装 CPU 依赖的解释器。

## 本地验证

```powershell
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe tests/mcp_smoke.py
.\.venv\Scripts\python.exe benchmarks/evaluate.py
pnpm --dir desktop test:e2e
```

[评测复现](./benchmarks/README.md) · [客户端示例](./examples/mcporter.mjs) · [第三方说明](./THIRD_PARTY_NOTICES.md)
