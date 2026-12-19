# Pixen v0.3 · evidence evaluation

## Fixed corpus and observed results

[30 original PNGs and labels](fixtures/cases.json) · [Compact comparison](compact-report.json) · [Historical standard run](evidence-report.json) · [Evaluation code](evaluate.py)

Each image is 1920 × 1080. The terminal, editor and settings templates have ten variants each and two questions per variant. The first six variants per template are development cases, the remaining four are held out. These sets share templates, so even the held-out cases are not a measure of generalization in the wild. The three examples under `examples/` are separate smoke tests, not part of the 30. The generator records bounding boxes from the rendered HTML before OCR. File hashes freeze the corpus.

**Retrieval only, no answer model.** On Windows / Python 3.12.3, we compared the complete OCR stream with one question-specific extraction, without a second pass. A literal hit requires the exact, case-sensitive reference string with token boundaries. A grounded hit additionally requires the matching line to overlap the annotated rectangle (IoU ≥ 0.40). Every answerable question remains in the denominator.

| Slice | Questions | Answerable | Full OCR literal | Pixen literal + location | Unknown on unsupported |
| --- | ---: | ---: | ---: | ---: | ---: |
| Development | 36 | 33 | 33 | 33 | 3/3 |
| Held out | 24 | 22 | 21 | 21 | 2/2 |
| Total | 60 | 55 | 54 | 54 | 5/5 |

No answerable case was marked unknown. **Miss:** in [editor-08](fixtures/editor-08.png), OCR read the initial capital I in `Ivory` as a lowercase l. Pixen returned the correct line with the same wrong string. No rule or ground-truth substitution was added to correct it. The five unsupported questions ask about a disabled state absent from the visible text.

## Compact mode vs the same index

The [compact run](compact-report.json) compares full OCR (lines joined by newlines), standard JSON and `--compact` JSON. Both JSON formats use the same question, session ID, retrieval and estimated budget of 500. The runner checks text, IDs, coordinates, status and reasons for equality and rejects truncation on this corpus. The table counts complete serialized payloads with local `o200k_base`, not the runtime character estimate.

| Median tokens | Full OCR | Standard JSON | Compact JSON | Paired saving vs OCR |
| --- | ---: | ---: | ---: | ---: |
| Terminal | 126 | 91 | 56 | 55.56% |
| Editor | 67.5 | 80.5 | 45.5 | 31.58% |
| Settings | 24 | 88.5 | 48 | −93.50% |
| Held out | 68 | 86 | 50 | 31.86% |
| All | 67.5 | 86 | 50 | 31.58% |

Savings are the median of `100 × (1 − compact / reference)` **per question**, not the ratio of medians. Compared with standard JSON the paired saving is 42.68%. The runtime character estimate gives 49.19% vs OCR. On short settings pages, grounding costs more than all the original text. No chat instructions, schemas, images, transport or provider usage are counted. The first image took 4,709 ms; median indexing on the next 29 distinct images was 1,785 ms on this CPU. Median cached extraction was 10.0 ms.

## Historical standard run

The following numbers describe the [earlier run](evidence-report.json) before changes to ranking, session IDs and serialization. They are not the standard arm above.

| Median estimated input per question | Full OCR text | Pixen JSON |
| --- | ---: | ---: |
| Terminal | 127 | 68 |
| Editor | 62 | 79 |
| Settings | 24 | 72.5 |
| All | 62 | 68 |

This counts the full JSON evidence payload, not a chat prompt, tool definitions, transport or provider usage. It does not turn image bytes into visual tokens. The median **paired** reduction, computed per question before aggregation, was **−27.0%**: structured evidence cost more on these short inputs. The 30% savings target was not demonstrated. The first uncached image took 5,003 ms, the next 29 distinct images with a warm worker had median indexing time 1,845 ms, and repeated question extraction had median 9.1 ms. These are measurements on one Windows machine, not guarantees.

## Reproduce locally

Run from the repository root after installing the CPU extra. Regeneration is not needed; the checked-in PNGs are authoritative. The optional export contains each task three times, as a relative image path (from this directory), full OCR text and Pixen JSON, **without ground truth**.

```powershell
# Optional local tokenizer (Node.js); no provider credentials required
npm install --prefix .tools/tokenizer --ignore-scripts --no-audit --no-fund gpt-tokenizer@3.4.0
$env:NODE_PATH = (Resolve-Path .tools/tokenizer/node_modules).Path
.\.venv\Scripts\python.exe benchmarks/evaluate.py --compact --o200k --export benchmarks/generated/compact.json
```

The runner verifies hashes and writes `compact-report.json`. Omit `--o200k` for estimates only (no Node.js dependency). Without either flag, a new standard-only run replaces `evidence-report.json`. To render alternate samples with Edge, run `node scripts/evidence.mjs --benchmark` from `desktop/`; these go to `benchmarks/generated/v03/`, not the frozen set. Without the flag it renders the three CLI examples. To regenerate the [walkthrough](../docs/evidence.gif), use `node scripts/evidence-demo.mjs` from `desktop/` with FFmpeg on PATH. The example answer is formatted from the actual terminal OCR response; it is not an LLM run.

## Client interoperability (separate from retrieval)

[The MCPorter script](../examples/mcporter.mjs) opens one stdio session, lists the tools, extracts the error and requests one crop for the same ID. Windows compact test with MCPorter 0.18.0: discovery 1,128 ms; first extract 3,444 ms; follow-up 210 ms. Both readings contained `EADDRINUSE` and `4173` in `r08`, at [49,487,745,514] and [44,482,750,519]. Horizontal single-line recognition uses the entire padded crop, so the second box reports that tile's bounds rather than a second detector's estimate. Each result was one text block with no duplicate structured content. This checks the actual client transport and tool calls, **not** autonomous agent behavior or model billing.

```powershell
npm install --prefix .tools/client --ignore-scripts --no-audit --no-fund mcporter@0.18.0
Copy-Item examples/mcporter.mjs .tools/client/check.mjs
node .tools/client/check.mjs
node .tools/client/check.mjs --compact
.\.venv\Scripts\python.exe tests/mcp_smoke.py
```

## Generalization and L3 visual escalation

To test beyond the three fixed templates above, run the offline CPU generalization suite:

```powershell
.\.venv\Scripts\python.exe benchmarks/evaluate_generalization.py
```

It writes [generalization-report.json](generalization-report.json) covering 41 questions across checked-in samples (`editor-00.png`, `settings-00.png`, `examples/`, `desktop/public/samples/`) and on-the-fly Pillow synthetic layouts (multi-section settings with repeated non-Save controls, horizontal key-value tables, and Python tracebacks):

- **Retrieval & guards:** **35/35** answerable questions matched natural English/Chinese phrasings (camelCase/snake_case fields, stack trace file/line, exit codes, commands, generalized section scoping, and horizontal KV pairs). **6/6** unsupported, missing-section, disabled-state, or clipped questions returned `unknown` (0% guess rate). Median cached query time: **0.45 ms**.
- **L3 crop pixel reduction (`include_image=true`):** When OCR is ambiguous (such as `editor-08.png` reading `Ivory` as `lvory`) or visual state must be checked, returning only the padded region PNG cuts pixel area by **95.18%–99.24%** (`editor-08.png` `r02`: 1920×1080 → 423×47, 53,348 B → 5,736 B; `examples/settings.png` `r05`: 1130×590 → 85×60, 15,064 B → 1,524 B).

## Matched model comparison (runner included, live model not measured here)

No images or OCR were sent to a model provider on this machine. Use [run_model_eval.py](run_model_eval.py) to run all three arms (`image`, `ocr`, `pixen`) against a local Ollama vision model or an OpenAI-compatible vision API and score immediately with `evaluate.py --score`:

```powershell
# Local Ollama vision model (temperature 0, output cap 128, real prompt_eval_count usage)
.\.venv\Scripts\python.exe benchmarks/run_model_eval.py --provider ollama --model qwen3-vl:4b --score

# OpenAI-compatible vision endpoint
.\.venv\Scripts\python.exe benchmarks/run_model_eval.py --provider openai --endpoint https://api.openai.com/v1 --model gpt-4o-mini --score
```

For manual or custom harnesses, feed the original PNG as an image (not base64 plain text). In `fixed` mode use one of the exported payloads per task. In `client` mode log **all** turns including discovery, schemas, tool results and any follow-up. Permit at most one targeted reread in the Pixen arm. Never combine fixed and client runs.

Use `python benchmarks/evaluate.py --score benchmarks/generated/run.json` with a JSON array of 180 records, one per ID and arm. A record has this shape (illustrative, not a measurement):

```json
{"id":"terminal-00.png:0","arm":"pixen","model":"model-id","output_limit":128,
 "mode":"fixed","answer":"EADDRINUSE","bbox":[48,780,501,820],"rereads":0,
 "elapsed_ms":1000,"rounds":[{"source":"unavailable","input_tokens":null}]}
```

Arms: `image`, `ocr`, `pixen`. Use the exact short answer or JSON null for unknown, and a cited box or null. Each round's source is `usage`, `estimate` or `unavailable`. Only complete same-source totals enter the respective medians; paired differences only use comparable records. The sibling `.scores.json` includes per-task correctness, failures, refusal/guess rates, grounding, time, and deltas versus both alternatives. A refusal on an answerable task counts as incorrect. No model-accuracy threshold or image-token reduction has been verified.

---

## Historical desktop retrieval benchmark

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
