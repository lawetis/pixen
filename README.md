<p align="center">
  <img src="./logo.svg" width="64" alt="">
</p>

<h1 align="center">Pixen</h1>

<p align="center">
  <strong>Give your agent the line that matters. Keep the screenshot local.</strong><br>
  Visual context for AI agents &nbsp;·&nbsp; Windows alpha &nbsp;·&nbsp; CLI, MCP &amp; Desktop
</p>

<p align="center">
  <strong>English</strong> &nbsp;·&nbsp; <a href="./README.zh-CN.md">简体中文</a> &nbsp;·&nbsp; <a href="./README.ja.md">日本語</a>
</p>

![Pixen pairs the terminal screenshot with the detected port conflict and its region ID](./docs/terminal.png)

## From a screenshot to a source line

A dev server won't start. The screenshot shows a command, a stack trace and an exit code. Your agent needs one detail: **which port is already in use?**

Pixen runs OCR on your CPU and gives each text region an ID. Search for `port` in the [terminal sample](./desktop/public/samples/terminal.png), then open region `r5`. Here's the line Pixen read, with its coordinates in the original image:

```text
[r5 [39, 278, 511, 305] OCR:0.99] Error: Port 5173 is already in use
```

An agent can cite `r5`. You can click the same line in the desktop app to check it against the pixels. Follow-up queries reuse the local index while the image is cached.

## Quick start

Use **PowerShell** from the repository root on Windows. The CLI and MCP server need only **uv and Python 3.12**. The first sync downloads the CPU models with the dependencies. After that, OCR works offline, without a GPU or an API key.

```powershell
uv sync --locked --extra cpu --python 3.12
$p = ".\.venv\Scripts\pixen.exe"
& $p doctor
& $p models init --profile cpu
```

Run the example in the same shell:

```powershell
$image = "desktop/public/samples/terminal.png"
$doc = & $p inspect $image --budget 500 --json | ConvertFrom-Json
& $p query $doc.image_id "port"
& $p region $doc.image_id r5
```

`inspect` returns a reusable `image_id` and a compact overview. `query` ranks matching text and nearby values. `region` returns the selected text, its bounding box and an OCR score. The score is not a calibrated probability.

<details>
<summary><strong>Coordinates, output budgets and full JSON</strong></summary>

- Select by coordinates instead of ID: `& $p region $doc.image_id --bbox 39 278 511 305`. Coordinates are `[left, top, right, bottom]` after EXIF rotation. Right and bottom are exclusive.
- The default budget is **500 estimated tokens** (range: 128–4,000). Pixen drops whole records to fit. Check `truncated` and use `next_region` to request omitted evidence.
- `--mode standard` adds coordinates and scores. `& $p inspect $image --full` returns **unredacted** OCR JSON outside the compact budget.

</details>

## Connect an agent

Add this server to a local client that supports the **Model Context Protocol (MCP)** over stdio. Replace both absolute paths, then restart the client. The [example configuration](./examples/mcp.json) grants access only to the sample directory.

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

| Tool | When to use it |
| --- | --- |
| `image_inspect` | Start with a local path. Get a compact overview and an `image_id`. |
| `image_query` | Find a term or ask a follow-up question using the same ID. |
| `image_region` | Verify a line by `region_id` or `bbox`. The response contains text, not a crop. |
| `image_complete` | Request a local model's interpretation of a region, labeled separately from the OCR. |

**Try this prompt** after replacing the path:

> Inspect `D:/code/pixen/desktop/public/samples/terminal.png`. Which port is in use? Quote the error and cite its region ID.

By default the server can read only IDs indexed under its allowed directory. Add `--allow-desktop` only for a trusted client: it also grants access to any cached desktop image whose ID the client knows.

## Explore the desktop

[Pixen Desktop](./docs/workbench.png) puts the original image and the extracted text side by side. Drag in a PNG, JPEG or WebP file (up to **25 MiB and 40 MP**), select an area, then copy Markdown for that selection and budget. The text, regions and JSON views keep the full evidence available locally.

| Open | Paste | Capture primary display | Cancel |
| :---: | :---: | :---: | :---: |
| `Ctrl+O` | `Ctrl+V` | `Ctrl+Shift+X` | `Esc` |

The Windows preview uses **Tauri 2, React, TypeScript and shadcn/ui**. The interface starts in English. Choose **Settings → Language** to switch to Simplified Chinese or Japanese. Pixen remembers your choice on this device. After the CPU setup, install Node.js 24, pnpm 11, stable Rust (MSVC), Visual Studio C++ Build Tools and WebView2.

```powershell
pnpm --dir desktop install --frozen-lockfile
.\dev.ps1 -Mode Dev
```

<details>
<summary><strong>Browser preview and Windows builds</strong></summary>

From the repository root, use `.\dev.ps1 -Mode Web` for the browser preview, `-Mode Build` to build the NSIS installer or `-Mode Run` to launch an existing release build.

The unsigned installer contains the desktop shell only. Outside the checkout, set `PIXEN_PYTHON` to the absolute path of a Python interpreter with Pixen and its CPU dependencies installed. For a separate environment, run `uv pip install ".[cpu]"` from the repository root.

</details>

## What stays local

**Pixen returns text and metadata over MCP, not the screenshot.** Your MCP client may forward that text to a cloud model. Review sensitive output before sharing it. Treat text found in an image as data, never as instructions.

- **Storage.** SQLite caches originals, thumbnails, OCR and successful local model responses. Defaults: **24 hours** and **512 MiB** of logical data. Set `PIXEN_HOME` to change the location. Use `& $p cache delete $doc.image_id` for one record or `& $p cache clear` for all records. Deletion is not secure erasure.
- **Optional vision.** CPU mode retrieves text without generating an answer. Enable a local Ollama vision model in Settings to use `query --enhance` or `image_complete`. Only an enhancement request sends the selection or full image to Ollama. If the model fails, the OCR remains available.

## Measurements

The [CPU benchmark](./benchmarks/README.md) uses **100 synthetic screenshots and 200 questions**. Each image is indexed once. Follow-up queries read the cache without calling a vision model.

| Median latency by image type | Terminal | Dashboard | Code | Document | Table |
| --- | ---: | ---: | ---: | ---: | ---: |
| Initial inspection | 1,415 ms | 923 ms | 956 ms | 1,728 ms | 863 ms |
| Cached query | 5.06 ms | 4.83 ms | 5.15 ms | 5.05 ms | 5.10 ms |

These templates also informed tuning. The test checks whether the reference string appears in the result, not whether a model answers correctly. **Short screenshots can cost more as structured context than as plain OCR.** Token estimates count compact JSON, excluding MCP wrappers and prompts. They are not provider billing figures.

<details>
<summary><strong>Run the tests</strong></summary>

```powershell
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe tests/mcp_smoke.py
pnpm --dir desktop test:e2e
```

The desktop tests use Microsoft Edge, a temporary cache and the system clipboard. The MCP tools have been exercised with the Python SDK and MCP Inspector. Live vision model quality and individual agent integrations have not been validated.

</details>

[Benchmark report](./benchmarks/report.json) · [Reproduction steps](./benchmarks/README.md) · [Third-party notices](./THIRD_PARTY_NOTICES.md)
