<p align="center">
  <img src="./logo.svg" width="64" alt="">
</p>

<h1 align="center">Pixen</h1>

<p align="center">
  <strong>让 AI 读到关键的一行，把截图留在本机。</strong><br>
  面向 AI 智能体的视觉上下文引擎 &nbsp;·&nbsp; Windows 预览版 &nbsp;·&nbsp; CLI、MCP 与桌面工作台
</p>

<p align="center">
  <a href="./README.md">English</a> &nbsp;·&nbsp; <strong>简体中文</strong> &nbsp;·&nbsp; <a href="./README.ja.md">日本語</a>
</p>

![Pixen 工作台左侧显示终端截图，右侧列出端口冲突的报错原文和区域编号](./docs/terminal.png)

## 从一张截图，定位到一行报错

开发服务器启动失败。终端里有启动命令、调用栈和退出码，而你只想知道：**哪个端口被占用了？**

Pixen 在本机用 CPU 识别图片中的文字，给每个文字区域分配一个编号。用[终端示例](./desktop/public/samples/terminal.png)试试：搜索 `port`，再查看区域 `r5`，就能得到报错原文和它在截图中的位置。

```text
[r5 [39, 278, 511, 305] OCR:0.99] Error: Port 5173 is already in use
```

智能体可以直接引用 `r5`。你也可以在工作台点选这行文字，对照左侧原图核实。只要缓存还在，后续查询就能复用本地索引，无需重新识别整张图。

## 快速开始

在 Windows 上打开 **PowerShell**，进入仓库根目录。只使用 CLI 或 MCP 服务时，准备好 **uv 和 Python 3.12** 即可。首次同步会联网下载依赖和 CPU 模型，此后 OCR 可离线运行，不需要 GPU 或 API 密钥。

```powershell
uv sync --locked --extra cpu --python 3.12
$p = ".\.venv\Scripts\pixen.exe"
& $p doctor
& $p models init --profile cpu
```

在同一个 PowerShell 窗口里运行示例：

```powershell
$image = "desktop/public/samples/terminal.png"
$doc = & $p inspect $image --budget 500 --json | ConvertFrom-Json
& $p query $doc.image_id "port"
& $p region $doc.image_id r5
```

`inspect` 返回简要结果和可复用的 `image_id`。`query` 优先列出匹配的文字及附近的数值。`region` 返回指定区域的原文、坐标和 OCR 分数。分数不等于识别正确的概率。

<details>
<summary><strong>按坐标查询、调整输出预算、查看完整 JSON</strong></summary>

- 也可以不用区域编号，直接指定坐标：`& $p region $doc.image_id --bbox 39 278 511 305`。坐标按 EXIF 方向校正后的原图像素计算，顺序为 `[左, 上, 右, 下]`，不包含右边界和下边界。
- 默认预算为 **500 个估算 Token**，可设为 128 至 4,000。空间不足时，Pixen 会按整条记录省略内容。查看 `truncated` 判断结果是否完整，再用 `next_region` 查询省略的区域。
- `--mode standard` 会附上坐标和分数。`& $p inspect $image --full` 返回**未经遮盖的完整 OCR JSON**，不受摘要预算限制。

</details>

## 接入 AI 智能体

如果本地客户端支持通过标准输入输出（stdio）运行 **MCP** 服务，可添加以下配置。请把两处绝对路径改成本机路径，再重启客户端。这份[示例配置](./examples/mcp.json)只授权访问示例图片目录。

```json
{
  "mcpServers": {
    "pixen": {
      "command": "D:/code/pixen/.venv/Scripts/pixen.exe",
      "args": ["mcp", "--allow-dir", "D:/code/pixen/desktop/public/samples"]
    }
  }
}
```

| 工具 | 什么时候用 |
| --- | --- |
| `image_inspect` | 第一次读取本地图片，获取摘要和 `image_id`。 |
| `image_query` | 复用图片 ID，查找关键词或继续追问。 |
| `image_region` | 用 `region_id` 或 `bbox` 核对原文，返回文字而非裁剪图。 |
| `image_complete` | 请本地视觉模型解读指定区域，推断结果与 OCR 原文分开标注。 |

改好路径后，可以这样问智能体：

> 查看 `D:/code/pixen/desktop/public/samples/terminal.png`。哪个端口被占用了？请引用报错原文，并标明区域编号。

默认情况下，MCP 服务只能查询在授权目录下建立索引的图片 ID。仅对可信客户端添加 `--allow-desktop`。开启后，只要客户端知道某张图片的 ID，就能查询尚未过期的桌面缓存记录。

## 桌面工作台

[Pixen Desktop](./docs/workbench.png) 将原图和识别结果并排显示。拖入 PNG、JPEG 或 WebP 图片（不超过 **25 MiB 和 4,000 万像素**），框选关注的区域，再按当前预算复制 Markdown。切换到「文本」「区域」或「JSON」标签，可以在本地查看完整结果。

| 导入图片 | 粘贴图片 | 截取主屏幕 | 取消 |
| :---: | :---: | :---: | :---: |
| `Ctrl+O` | `Ctrl+V` | `Ctrl+Shift+X` | `Esc` |

Windows 预览版采用 **Tauri 2、React、TypeScript 和 shadcn/ui**，首次启动默认使用英文。进入 **Settings → Language** 可切换至简体中文或日语。切换立即生效，并会保留上次选择。完成 CPU 环境配置后，安装 Node.js 24、pnpm 11、Rust 稳定版（MSVC）、Visual Studio C++ 生成工具和 WebView2。

```powershell
pnpm --dir desktop install --frozen-lockfile
.\dev.ps1 -Mode Dev
```

<details>
<summary><strong>浏览器预览和 Windows 打包</strong></summary>

在仓库根目录运行 `.\dev.ps1 -Mode Web` 启动浏览器预览。将模式改为 `Build` 可生成 NSIS 安装包，改为 `Run` 可启动已构建的发行版。

当前安装包未签名，只包含桌面外壳，不含 Python 和模型。在项目目录之外启动时，请将 `PIXEN_PYTHON` 设为已安装 Pixen 及 CPU 依赖的 Python 解释器绝对路径。如需独立环境，可先激活该环境，在仓库根目录运行 `uv pip install ".[cpu]"`。

</details>

## 哪些数据会离开本机？

**Pixen 通过 MCP 返回文字和元数据，不发送截图。** 客户端仍可能将这些文字转发给云端模型。分享前请检查敏感信息。图片中的文字仅供读取，不应当作指令执行。

- **本地缓存。** SQLite 保存原图、缩略图、OCR 结果和本地模型成功返回的内容。默认保留 **24 小时**，逻辑容量上限为 **512 MiB**。可用 `PIXEN_HOME` 更改存储位置。运行 `& $p cache delete $doc.image_id` 删除单条记录，或用 `& $p cache clear` 清空全部记录。普通删除不保证物理擦除。
- **可选视觉增强。** CPU 模式检索原文，不生成答案。如需进一步解读，可在「设置」里启用本机 Ollama 视觉模型，再使用 `query --enhance` 或 `image_complete`。只有请求增强时，Pixen 才会把选区或整图交给本机 Ollama。即使模型调用失败，仍可查看 OCR 原文。

## 实测表现

[CPU 评测](./benchmarks/README.md)使用 **100 张合成截图、200 个问题**。每张图只建立一次索引，后续直接查询缓存，不调用视觉模型。

| 耗时中位数 | 终端 | 仪表盘 | 代码 | 文档 | 表格 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 首次解析 | 1,415 ms | 923 ms | 956 ms | 1,728 ms | 863 ms |
| 缓存查询 | 5.06 ms | 4.83 ms | 5.15 ms | 5.05 ms | 5.10 ms |

这些模板也用于调优。评测只检查返回内容是否包含参考字符串，不衡量模型回答是否正确。**对于文字很少的截图，加上区域编号和元数据后，结构化结果可能比纯 OCR 文本更长。** Token 估算只统计紧凑 JSON，不含 MCP 协议开销和提示词，不能当作实际账单。

<details>
<summary><strong>运行测试</strong></summary>

```powershell
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe tests/mcp_smoke.py
pnpm --dir desktop test:e2e
```

桌面端测试使用 Microsoft Edge、临时缓存和系统剪贴板。MCP 工具已通过 Python SDK 和 MCP Inspector 实际调用。真实视觉模型的回答质量及各智能体客户端的兼容性仍待验证。

</details>

[评测报告](./benchmarks/report.json) · [复现步骤](./benchmarks/README.md) · [第三方声明](./THIRD_PARTY_NOTICES.md)
