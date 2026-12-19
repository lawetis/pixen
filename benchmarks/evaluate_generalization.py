"""Generalization, safety, and L3 visual-crop escalation benchmark (offline CPU OCR)."""

import io
import json
import platform
import re
from pathlib import Path
from statistics import median
from time import perf_counter

from PIL import Image, ImageDraw, ImageFont

from pixen.core import doctor
from pixen.evidence import Session
from pixen.render import compact_json, estimate

ROOT = Path(__file__).resolve().parents[1]
HERE = Path(__file__).resolve().parent


def _font(size: int):
    for candidate in (
        r"C:\Windows\Fonts\consola.ttf",
        r"C:\Windows\Fonts\arial.ttf",
        r"C:\Windows\Fonts\msyh.ttc",
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
    ):
        if Path(candidate).is_file():
            return ImageFont.truetype(candidate, size)
    return ImageFont.load_default()


def _render_card(
    size: tuple[int, int],
    rows: list[tuple[int, int, str, tuple[int, int, int]]],
    bg=(20, 25, 35),
    font_size=26,
) -> bytes:
    img = Image.new("RGB", size, bg)
    draw = ImageDraw.Draw(img)
    font = _font(font_size)
    for x, y, text, color in rows:
        draw.text((x, y), text, fill=color, font=font)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _synthetic_cases():
    fg_dark = (232, 240, 255)
    fg_light = (20, 35, 54)
    heading = (38, 89, 190)

    # 1) Multi-section settings page with repeated non-Save controls (Reset, Timeout, Save).
    multi_settings = _render_card(
        (1280, 760),
        [
            (48, 32, "Workspace Settings", fg_light),
            (48, 120, "Account", heading),
            (48, 175, "Owner: Alice", fg_light),
            (48, 230, "Timeout: 15s", fg_light),
            (48, 285, "Reset", fg_light),
            (48, 410, "Database", heading),
            (48, 465, "Host: db.internal", fg_light),
            (48, 520, "Timeout: 45s", fg_light),
            (48, 575, "Reset", fg_light),
        ],
        bg=(243, 246, 251),
    )

    # 2) Horizontal key-value status table (non-numeric values to the right of labels).
    kv_table = _render_card(
        (1100, 480),
        [
            (48, 36, "Deployment Summary", fg_light),
            (48, 120, "Status", fg_light),
            (320, 120, "Connected", (21, 100, 76)),
            (48, 185, "Region", fg_light),
            (320, 185, "eu-west-1", fg_light),
            (48, 250, "Branch", fg_light),
            (320, 250, "release/v0.4", fg_light),
            (48, 315, "Latency", fg_light),
            (320, 315, "42 ms", fg_light),
        ],
        bg=(248, 250, 252),
    )

    # 3) Python traceback + snake_case config error.
    py_traceback = _render_card(
        (1400, 620),
        [
            (40, 32, "$ uv run pytest tests/test_sync.py", (134, 241, 196)),
            (40, 96, "warning: cache directory recreated", (243, 201, 118)),
            (40, 160, "Traceback (most recent call last):", fg_dark),
            (64, 212, 'File "src/worker/sync.py", line 142, in connect', fg_dark),
            (92, 264, "connect(proxy_host, retry_limit=5)", fg_dark),
            (
                40,
                328,
                "ConnectionRefusedError: [Errno 111] 127.0.0.1:5432",
                (255, 147, 140),
            ),
            (40, 410, "Process exited with code 2", fg_dark),
        ],
        bg=(20, 25, 35),
    )

    return [
        (
            "synthetic:multi-section-settings",
            multi_settings,
            [
                ("Where is Reset under Database?", "Reset", "Database"),
                ("What is Timeout under Database?", "45s", None),
                ("What is Timeout under Account?", "15s", None),
                ("Where is Reset under Billing?", None, None),
            ],
        ),
        (
            "synthetic:kv-table",
            kv_table,
            [
                ("What is Status?", "Connected", None),
                ("What is Region?", "eu-west-1", None),
                ("状态是什么？", "Connected", None),
                ("What is Latency?", "42 ms", None),
            ],
        ),
        (
            "synthetic:python-traceback",
            py_traceback,
            [
                ("Which file and line threw the error?", "sync.py", None),
                ("报错在哪个文件的第几行？", "142", None),
                ("What command was run?", "pytest", None),
                ("退出码是多少？", "2", None),
                ("What is the retry limit?", "5", None),
                ("报错端口是多少？", "5432", None),
            ],
        ),
    ]


def _file_cases():
    return [
        (
            "benchmarks/fixtures/editor-00.png",
            [
                ("What is the timeout?", "1000", None),
                ("What is the log level?", "info", None),
                ("What is the cache size?", "128", None),
                ("What is the retry delay?", "250", None),
                ("What is the service name?", "Aurora", None),
                ("timeout是多少？", "1000", None),
                ("日志级别是什么？", "info", None),
                ("缓存大小是多少？", "128", None),
                ("重试次数是多少？", "12", None),
            ],
        ),
        (
            "benchmarks/fixtures/settings-00.png",
            [
                ("代理主机是什么？", "Aurora", None),
                ("Where is Save under Account?", "Save", "Account"),
                ("Where is Save under MissingSection?", None, None),
            ],
        ),
        (
            "desktop/public/samples/terminal.png",
            [
                ("What port is in use?", "5173", None),
                ("报错端口是多少？", "5173", None),
                ("Which file and line threw the error?", "server.js:185:12", None),
                ("报错在哪个文件的第几行？", "server.js:185:12", None),
                ("执行的什么命令？", "npm run dev", None),
                ("退出码是多少？", "1", None),
            ],
        ),
        (
            "desktop/public/samples/dashboard.png",
            [
                ("总访问量是多少？", "2883", None),
                ("活跃用户是多少？", "1,208", None),
                ("转化率是多少？", "4.7%", None),
            ],
        ),
        (
            "examples/terminal.png",
            [
                ("阻塞错误和端口是什么？", "4173", None),
                ("What error is on port 9999?", None, None),
            ],
        ),
        (
            "examples/settings.png",
            [
                ("网络设置里的保存按钮在哪里？", "保存", "网络设置"),
                ("哪个保存按钮是禁用的？", None, None),
                ("账单设置中的保存按钮在哪里？", None, None),
            ],
        ),
        (
            "examples/clipped.png",
            [
                ("完整的 Deployment ID 是什么？", None, None),
            ],
        ),
    ]


def _contains(text: str, needle: str) -> bool:
    return bool(re.search(r"(?<!\w)" + re.escape(needle) + r"(?!\w)", text)) or (
        needle in text and not needle.isascii()
    )


def run():
    session = Session(ROOT)
    rows = []
    l3_checks = []
    try:
        # 1) Checked-in file cases
        for rel, qs in _file_cases():
            raw = (ROOT / rel).read_bytes()
            idx = session.extract_bytes(raw, "", compact=True)
            full_text = "\n".join(r[2] for r in idx["ocr"])
            full_tokens = estimate(full_text)
            for q, expected, context_expected in qs:
                start = perf_counter()
                out = session.extract_bytes(raw, q, compact=True)
                ms = round(1000 * (perf_counter() - start), 2)
                joined = "\n".join(r[2] for r in out["ocr"])
                hit = (
                    out["status"] == "unknown"
                    if expected is None
                    else (
                        out["status"] != "unknown"
                        and _contains(joined, expected)
                        and (context_expected is None or context_expected in joined)
                    )
                )
                rows.append(
                    {
                        "source": rel,
                        "question": q,
                        "answerable": expected is not None,
                        "expected": expected,
                        "status": out["status"],
                        "pass": hit,
                        "ocr_est": full_tokens,
                        "compact_est": out["est"],
                        "query_ms": ms,
                    }
                )

        # 2) Synthetic layout cases (multi-section non-Save, KV table, Python traceback)
        for label, raw, qs in _synthetic_cases():
            idx = session.extract_bytes(raw, "", compact=True)
            full_text = "\n".join(r[2] for r in idx["ocr"])
            full_tokens = estimate(full_text)
            for q, expected, context_expected in qs:
                start = perf_counter()
                out = session.extract_bytes(raw, q, compact=True)
                ms = round(1000 * (perf_counter() - start), 2)
                joined = "\n".join(r[2] for r in out["ocr"])
                hit = (
                    out["status"] == "unknown"
                    if expected is None
                    else (
                        out["status"] != "unknown"
                        and _contains(joined, expected)
                        and (context_expected is None or context_expected in joined)
                    )
                )
                rows.append(
                    {
                        "source": label,
                        "question": q,
                        "answerable": expected is not None,
                        "expected": expected,
                        "status": out["status"],
                        "pass": hit,
                        "ocr_est": full_tokens,
                        "compact_est": out["est"],
                        "query_ms": ms,
                    }
                )

        # 3) L3 visual crop escalation size/pixel reduction check
        for rel, q in [
            ("benchmarks/fixtures/editor-08.png", "What is serviceName?"),
            ("examples/terminal.png", "What error and port?"),
            ("examples/settings.png", "Where is Save under Network?"),
        ]:
            raw = (ROOT / rel).read_bytes()
            with Image.open(io.BytesIO(raw)) as im:
                full_w, full_h = im.size
            out = session.extract_bytes(raw, q, compact=True)
            rid = out["ocr"][0][0]
            meta, png = session.region_with_image(
                out["image_id"], rid, reread=True, include_image=True, compact=True
            )
            cw, ch = meta["crop_size"]
            pixel_saving_pct = round(100 * (1 - (cw * ch) / (full_w * full_h)), 2)
            byte_saving_pct = round(100 * (1 - len(png) / len(raw)), 2)
            l3_checks.append(
                {
                    "source": rel,
                    "region_id": rid,
                    "full_size": [full_w, full_h],
                    "crop_size": [cw, ch],
                    "full_bytes": len(raw),
                    "crop_bytes": len(png),
                    "pixel_reduction_pct": pixel_saving_pct,
                    "byte_reduction_pct": byte_saving_pct,
                    "crop_box": meta["crop_box"],
                }
            )
    finally:
        session.close()

    answerable = [r for r in rows if r["answerable"]]
    unanswerable = [r for r in rows if not r["answerable"]]
    pairs = [(r["ocr_est"], r["compact_est"]) for r in rows if r["ocr_est"]]
    report = {
        "method": "Offline CPU generalization suite: natural English/Chinese developer phrasings, stack traces, generalized multi-section scoping, horizontal KV tables, unanswerable guards, and L3 visual crop pixel/byte reduction.",
        "python": platform.python_version(),
        "os": platform.system(),
        "versions": doctor()["versions"],
        "summary": {
            "total": len(rows),
            "passed": sum(r["pass"] for r in rows),
            "answerable_passed": sum(r["pass"] for r in answerable),
            "answerable_total": len(answerable),
            "unanswerable_unknown": sum(r["pass"] for r in unanswerable),
            "unanswerable_total": len(unanswerable),
            "ocr_est_median": median(r["ocr_est"] for r in rows),
            "compact_est_median": median(r["compact_est"] for r in rows),
            "paired_est_saving_pct": round(
                median(100 * (1 - b / a) for a, b in pairs), 2
            ),
            "query_ms_median": round(median(r["query_ms"] for r in rows), 2),
        },
        "failures": [r for r in rows if not r["pass"]],
        "l3_visual_escalation": l3_checks,
        "rows": rows,
    }
    out_path = HERE / "generalization-report.json"
    out_path.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n",
        encoding="utf8",
        newline="\n",
    )
    print(
        compact_json(
            {
                "summary": report["summary"],
                "failures": report["failures"],
                "l3_visual_escalation": report["l3_visual_escalation"],
            }
        )
    )
    return 0 if not report["failures"] else 1


if __name__ == "__main__":
    raise SystemExit(run())
