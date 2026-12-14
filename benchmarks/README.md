# CPU retrieval benchmark

From the repo root after installing the CPU extra and desktop dependencies:

```powershell
cd desktop
node scripts/examples.mjs --benchmark
cd ..
.\.venv\Scripts\python.exe benchmarks/run.py
```

The generator renders original HTML templates with Playwright using Microsoft Edge, Windows fonts and a 960 × 564 viewport. Each of five templates (terminal, dashboard, code, document, inventory table) has 20 variants and two fixed questions per variant. Labels and images are generated under `benchmarks/generated`. The runner uses a temporary database, loads each image once, calls two queries per image, writes detailed `generated/measurements.json` and aggregates to [report.json](report.json). Timings depend on system load. A CPU model is initialized on the first inspect; latter calls reuse it. Queries read the index without calling a VLM.

- A hit is a case-insensitive substring match of the reference value in the corresponding output. This measures evidence retrieval, not semantic QA, reading-order quality, safety, or OCR character accuracy. A number anywhere in the result can count. The examples are small, repetitive and also used for tuning: not a held-out test.
- OCR tokens estimate plain recognized text only. Compact (budget 500) and query (128) count the application JSON, including evidence IDs and metadata, not the MCP protocol or prompt. The short examples can cost **more** as structured context than as plain text. Query costs are per call, not cumulative.
- [Reading-order run](reading-order.json): the next OCR block was often a neighboring column header rather than the value, reducing dashboard recall. [Distance-only run](distance-only.json): spatial matching improved those cards, but the next product name could be closer than the same-row inventory count. The final rule discounts the distance to a numeric candidate by half a label height. Both synthetic regressions have tests in `tests/test_ranking.py`.
- No photos, third-party screenshots, live multimodal answers, actual model usage or prices are included. No claim of token savings against raw images is supported by this benchmark.
