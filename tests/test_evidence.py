"""Contract tests without model downloads."""

import io
import os
import subprocess
import sys

import pytest
from PIL import Image

from pixen import engines
from pixen.evidence import Session
from pixen.ingest import LocalFiles
from pixen.ocr import CPU, scan
from pixen.regions import arrange
from pixen.render import compact_json, estimate
from pixen.schemas import Error, Region


def row(text, y=40, x=30, right=280, score=0.98):
    return Region(id="unused", text=text, ocr_score=score, bbox=(x, y, right, y + 24))


def session(tmp_path, rows, crop=None, **options):
    (tmp_path / "a").write_bytes(b"a")

    def read(raw, box=None):
        return crop if box else arrange(rows, (640, 480))

    return Session(tmp_path, reader=read, **options)


def fails(code, fn, *args, **kwargs):
    with pytest.raises(Error) as exc:
        fn(*args, **kwargs)
    assert exc.value.data["code"] == code
    return exc.value.data


def test_rank_and_exact_identity(tmp_path):
    message = "listen EADDRINUSE: address already in use 127.0.0.1:4173"
    engine = session(
        tmp_path,
        [
            row(message, 240),
            row("warning: refresh cache", 66),
            row("Profiler port: 9090", 140),
        ],
    )
    index = engine.extract("a")
    assert [r["region_id"] for r in index["evidence"]] == ["r01", "r02", "r03"]
    for q in [
        "阻塞错误和端口是什么？",
        "What error and port?",
        "エラーとポートは？",
        "EADDRINUSE",
        "4173",
    ]:
        result = engine.extract("a", q)
        assert result["status"] == "ok"
        assert result["evidence"] == [index["evidence"][2]]
        assert result["evidence"][0]["text"] == message
    assert engine.extract("a", "9090")["evidence"] == [index["evidence"][1]]
    for q in ["port 9811", "EACCES", "database connection", "权限设置"]:
        assert engine.extract("a", q)["status"] == "unknown"


def test_sections_unknown_and_order(tmp_path):
    engine = session(
        tmp_path,
        [row("通知设置", 10), row("保存", 50), row("网络设置", 230), row("保存", 275)],
    )
    for q in ["网络设置中的保存按钮在哪里？", "Where is Save under Network?"]:
        assert [r["region_id"] for r in engine.extract("a", q)["evidence"]] == [
            "r04",
            "r03",
        ]
    assert engine.extract("a", "通知设置下的保存")["evidence"][0]["region_id"] == "r02"
    assert [r["region_id"] for r in engine.extract("a", "保存")["evidence"]] == [
        "r02",
        "r04",
    ]
    for q in ["哪个保存是禁用的？", "Which Save button is disabled?"]:
        assert engine.extract("a", q)["status"] == "unknown"
    assert session(tmp_path, []).extract("a")["unknowns"] == ["no_text"]
    assert (
        session(tmp_path, [row("ID: BX-18", right=639)]).extract("a", "ID")["status"]
        == "unknown"
    )
    assert (
        session(tmp_path, [row("abc", score=0.45)]).extract("a")["status"] == "unknown"
    )


def test_box_mapping_after_rotation_and_scale(monkeypatch):
    image = Image.new("RGB", (200, 350))
    exif = image.getexif()
    exif[274] = 6
    buf = io.BytesIO()
    image.save(buf, format="JPEG", exif=exif)

    def fake(tile, *, single_line=False):
        if tile.size == (350, 200):
            return [row("中英 test", 40, right=105)]
        assert single_line and tile.size == (166, 64)
        return [Region(id="r1", bbox=(8, 8, 158, 56), text="中英 test", ocr_score=0.98)]

    monkeypatch.setattr(engines, "recognize", fake)
    full = scan(buf.getvalue())[0]
    assert full.bbox == (30, 40, 105, 64)
    box, text, _ = scan(buf.getvalue(), full.bbox)
    assert box == full.bbox and text == full.text


@pytest.mark.parametrize("budget", [128, 129, 256, 500, 2000])
def test_budget_includes_all_fields(tmp_path, budget):
    lines = [row('中英 "a" \\ b' + str(i), i * 30 + 5) for i in range(15)]
    engine = session(tmp_path, lines)
    result = engine.extract("a", budget_tokens=budget)
    assert estimate(compact_json(result)) == result["estimated_tokens"] <= budget
    assert result["truncated"] == (len(result["evidence"]) < len(lines))
    assert result["evidence"][0]["text"] == lines[0].text
    huge = session(tmp_path, [row("evidence " + "长" * 2600), row("other", 130)])
    result = huge.extract("a", budget_tokens=budget)
    assert (
        result["status"] == "partial"
        and result["truncated"]
        and result["evidence"] == []
    )
    assert estimate(compact_json(result)) == result["estimated_tokens"] <= budget


def test_errors_and_busy(tmp_path):
    s = session(tmp_path, [])
    for budget in (127, 2001, False, "500", 130.2):
        fails("BUDGET_INVALID", s.extract, "a", budget_tokens=budget)
    fails("INVALID_ARGUMENT", s.extract, "a", reread=True)
    fails("REGION_NOT_FOUND", s.extract, "a", region_id="r99")
    with s.lock:
        fails("BUSY", s.extract, "a")
    cpu = CPU(timeout=0)
    try:
        fails("TIMEOUT", cpu, b"invalid")
        assert cpu.process is None
    finally:
        cpu.close()


def test_reread_once_preserves_old_result(tmp_path):
    calls = []

    def reader(data, box=None):
        calls.append(box)
        if box:
            return (box, "error 42", 0.98)
        return arrange([row("error 41")], (500, 500))

    (tmp_path / "a").write_bytes(b"x")
    engine = Session(tmp_path, reader=reader)
    original = engine.extract("a")
    key = original["image_id"]
    for _ in range(2):
        result = engine.region(key, "r01", True)
        assert (
            result["status"] == "partial"
            and "conflicting_readings" in result["unknowns"]
        )
        assert result["evidence"][0] == original["evidence"][0]
        assert result["evidence"][1]["source"] == "ocr_crop"
    assert engine.region(key, "r01") == original
    assert calls == [None, (30, 40, 280, 64)]


def test_lru_scoped_id_idle_and_memory(tmp_path):
    ticks = [1]
    s = session(tmp_path, [row("ok")], capacity=2, ttl=8, clock=lambda: ticks[0])
    for q in ["b", "c"]:
        (tmp_path / q).write_bytes(q.encode())
    (tmp_path / "copy").write_bytes(b"a")
    first = s.extract("a")["image_id"]
    second = s.extract("b")["image_id"]
    assert s.extract("copy")["image_id"] == first
    s.extract("c")
    assert fails("IMAGE_EXPIRED", s.region, second, "r01")["retryable"]
    assert s.extract("b")["image_id"] != second
    fails("IMAGE_EXPIRED", s.region, first, "r01")
    ticks[0] = 10
    s.reap()
    assert not s.cache
    tiny = session(tmp_path, [row("ok")], max_bytes=1500)
    tiny.extract("a")
    tiny.extract("b")
    assert len(tiny.cache) == 1
    fails("IMAGE_EXPIRED", tiny.region, first, "r01")


def test_paths_limits_and_open_identity(tmp_path, monkeypatch):
    folder = tmp_path / "in"
    folder.mkdir()
    file = folder / "ok"
    file.write_bytes(b"allowed")
    outside = tmp_path / "inside"
    outside.mkdir()
    secret = outside / "not-public"
    secret.write_bytes(b"not-allowed")
    gate = LocalFiles(folder)
    assert gate.read("ok") == b"allowed"
    for path in [
        folder,
        secret,
        "../inside/not-public",
        "//server/share/file",
        r"\\.\pipe\test",
        "file://x",
        "https://invalid",
        "bad\0",
        "missing",
    ]:
        out = fails("PATH_DENIED", gate.read, path)
        assert str(tmp_path) not in out["message"]
    if sys.platform == "win32":
        for path in ["CON", "nul.txt", "ok:stream", "C:temp"]:
            fails("PATH_DENIED", gate.read, path)
    with (folder / "huge").open("wb") as stream:
        stream.truncate(engines.MAX_SIZE + 1)
    fails("IMAGE_TOO_LARGE", gate.read, "huge")
    original = os.open

    def changed(path, flags):
        return original(secret, flags)

    with monkeypatch.context() as patch:
        patch.setattr(os, "open", changed)
        fails("PATH_DENIED", gate.read, "ok")
    fails("INVALID_IMAGE", engines.decode, b"bad")
    monkeypatch.setattr(engines, "MAX_PIXELS", 5)
    fails("IMAGE_TOO_LARGE", engines.decode, engines.encode(Image.new("RGB", (3, 2))))


def test_reparse_or_link(tmp_path):
    folder = tmp_path / "in"
    folder.mkdir()
    other = tmp_path / "out"
    other.mkdir()
    (other / "foo").write_text("denied")
    link = folder / "link"
    if os.name == "nt":
        import _winapi

        _winapi.CreateJunction(str(other), str(link))
    else:
        link.symlink_to(other, target_is_directory=True)
    fails("PATH_DENIED", LocalFiles(folder).read, "link/foo")
    fails("PATH_DENIED", LocalFiles, link)


def test_cli_invalid_budget():
    for value in ("127", "2001", "abc"):
        proc = subprocess.run(
            [
                sys.executable,
                "-m",
                "pixen.cli",
                "extract",
                "no-file",
                "--budget",
                value,
            ],
            check=False,
            capture_output=True,
            timeout=12,
        )
        assert (
            proc.returncode == 1
            and proc.stdout == b""
            and b"BUDGET_INVALID" in proc.stderr
        )


def test_read_detects_path_change_after_read(tmp_path, monkeypatch):
    p = tmp_path / "sample"
    p.write_bytes(b"test")
    gate = LocalFiles(tmp_path)
    original = gate._validate
    count = 0

    def swapped(path):
        nonlocal count
        count += 1
        if count == 3:
            path.write_bytes(b"longer test")
        return original(path)

    monkeypatch.setattr(gate, "_validate", swapped)
    fails("PATH_DENIED", gate.read, "sample")
    assert count == 3


def test_stdio_requires_permission():
    p = subprocess.run(
        [sys.executable, "-m", "pixen.cli", "mcp"],
        capture_output=True,
        check=False,
        timeout=10,
    )
    assert p.returncode and not p.stdout and b"--allow-dir" in p.stderr


def test_compact_keeps_coordinates_and_crop_conflicts(tmp_path):
    box = (30, 40, 280, 64)
    engine = session(tmp_path, [row("port: 8001")], crop=(box, "port: 8002", 0.93))
    default = engine.extract("a")
    compact = engine.extract("a", "端口", compact=True)
    original = [["r01", list(box), "port: 8001"]]
    assert compact["ocr"] == original
    assert compact["image_id"] == default["image_id"]
    assert (
        compact["est"] == estimate(compact_json(compact)) < default["estimated_tokens"]
    )
    assert "truncated" not in compact and "unknowns" not in compact
    out = engine.region(compact["image_id"], "r01", True, compact=True)
    assert out["status"] == "partial" and out["unknowns"] == ["conflicting_readings"]
    assert out["ocr"] == original and out["crop"] == [["r01", list(box), "port: 8002"]]
    assert engine.region(compact["image_id"], "r01", compact=True) == compact
    assert engine.extract("a", "port 9137", compact=True)["status"] == "unknown"


@pytest.mark.parametrize("budget", [128, 129, 250, 500, 2000])
def test_compact_counts_its_own_payload_and_only_whole_lines(tmp_path, budget):
    lines = [row('中英 "a" ' + str(i), 10 + i * 25) for i in range(16)]
    engine = session(tmp_path, lines)
    packet = engine.extract("a", budget_tokens=budget, compact=True)
    assert packet["est"] == estimate(compact_json(packet)) <= budget
    assert packet.get("truncated", False) == (len(packet["ocr"]) < len(lines))
    assert [r[2] for r in packet["ocr"]] == [
        r.text for r in lines[: len(packet["ocr"])]
    ]
    if budget == 128:
        standard = engine.extract("a", budget_tokens=budget)
        assert len(packet["ocr"]) > len(standard["evidence"])
    huge = session(tmp_path, [row("长" * 2400), row("wrong fallback", 130)])
    out = huge.extract("a", budget_tokens=budget, compact=True)
    assert out["truncated"] and not out["ocr"] and out["status"] == "partial"
    assert out["est"] == estimate(compact_json(out)) <= budget


def test_value_intent_and_aligned_numeric_neighbors(tmp_path):
    engine = session(
        tmp_path, [row("print(themeName)"), row("const themeName = 'Nature';", 90)]
    )
    assert [
        r[0] for r in engine.extract("a", "What is themeName?", compact=True)["ocr"]
    ] == ["r02"]
    assert len(engine.extract("a", "themeName")["evidence"]) == 2
    engine = session(
        tmp_path,
        [
            row("销售额"),
            row("转化率", x=340, right=500),
            row("2,060", 80),
            row("10%", 80, x=340, right=500),
        ],
    )
    assert [
        r[2] for r in engine.extract("a", "销售额是多少？", compact=True)["ocr"]
    ] == ["销售额", "2,060"]
    engine = session(tmp_path, [row("Total"), row("Unrelated", 72), row("900", 105)])
    assert [r[2] for r in engine.extract("a", "Total", compact=True)["ocr"]] == [
        "Total"
    ]


def test_identifier_splitting_and_bilingual_synonyms(tmp_path):
    engine = session(
        tmp_path,
        [
            row("export const serviceName = 'Aurora';", 40),
            row("const retryLimit = 12;", 80),
            row("const timeoutMs = 1000;", 120),
            row("const logLevel = 'info';", 160),
            row("const cacheSize = 128;", 200),
            row("proxy_host: db.internal", 240),
        ],
    )
    for q, expected in [
        ("What is the timeout?", "timeoutMs"),
        ("What is the log level?", "logLevel"),
        ("What is the cache size?", "cacheSize"),
        ("What is the service name?", "serviceName"),
        ("What is the retry limit?", "retryLimit"),
        ("What is the proxy host?", "proxy_host"),
        ("日志级别是什么？", "logLevel"),
        ("缓存大小是多少？", "cacheSize"),
        ("超时时间是多少？", "timeoutMs"),
        ("代理主机是什么？", "proxy_host"),
        ("タイムアウト", "timeoutMs"),
    ]:
        out = engine.extract("a", q, compact=True)
        assert out["status"] == "ok", q
        assert any(expected in r[2] for r in out["ocr"]), (q, out)
    assert engine.extract("a", "What is the redis password?", compact=True)["status"] == "unknown"


def test_generalized_section_scoping_and_missing_section(tmp_path):
    engine = session(
        tmp_path,
        [
            row("Settings", 10),
            row("Account", 80),
            row("Timeout: 15s", 115),
            row("Reset", 150),
            row("Save", 185),
            row("Database", 320),
            row("Timeout: 45s", 355),
            row("Reset", 390),
            row("Save", 425),
        ],
    )
    res = engine.extract("a", "Where is Reset under Database?", compact=True)
    assert [r[0] for r in res["ocr"]] == ["r08", "r06"]
    res2 = engine.extract("a", "What is Timeout under Database?", compact=True)
    assert any("45s" in r[2] for r in res2["ocr"])
    assert not any("15s" in r[2] for r in res2["ocr"])
    for missing_q in [
        "Where is Save under Billing?",
        "Where is Reset under Billing?",
        "账单设置中的保存按钮在哪里？",
    ]:
        out = engine.extract("a", missing_q, compact=True)
        assert out["status"] == "unknown" and out["unknowns"] == ["section_not_found"]


def test_stack_trace_port_and_horizontal_kv(tmp_path):
    engine = session(
        tmp_path,
        [
            row("$ npm run dev", 20),
            row("Error: Port 5173 is already in use", 60),
            row("at Server.onError (server.js:185:12)", 95),
            row("Process exited with code 1", 130),
        ],
    )
    port_out = engine.extract("a", "报错端口是多少？", compact=True)
    assert [r[0] for r in port_out["ocr"]] == ["r02"]
    stack_out = engine.extract("a", "报错在哪个文件的第几行？", compact=True)
    assert [r[0] for r in stack_out["ocr"]] == ["r03"]
    exit_out = engine.extract("a", "退出码是多少？", compact=True)
    assert [r[0] for r in exit_out["ocr"]] == ["r04"]
    cmd_out = engine.extract("a", "执行的什么命令？", compact=True)
    assert [r[0] for r in cmd_out["ocr"]] == ["r01"]

    kv = session(
        tmp_path,
        [
            row("Status", 80, x=40, right=140),
            row("Connected", 80, x=220, right=360),
            row("Region", 120, x=40, right=140),
            row("eu-west-1", 120, x=220, right=360),
        ],
    )
    assert [r[2] for r in kv.extract("a", "What is Status?", compact=True)["ocr"]] == [
        "Status",
        "Connected",
    ]
    assert [r[2] for r in kv.extract("a", "状态是什么？", compact=True)["ocr"]] == [
        "Status",
        "Connected",
    ]


def test_multi_allow_dir_isolation(tmp_path):
    dir1 = tmp_path / "one"
    dir2 = tmp_path / "two"
    outside = tmp_path / "outside"
    for d in (dir1, dir2, outside):
        d.mkdir()
    (dir1 / "first.png").write_bytes(b"first")
    (dir2 / "second.png").write_bytes(b"second")
    (outside / "secret.png").write_bytes(b"secret")
    gate = LocalFiles([dir1, dir2])
    assert gate.read("first.png") == b"first"
    assert gate.read("second.png") == b"second"
    assert gate.read(dir2 / "second.png") == b"second"
    fails("PATH_DENIED", gate.read, outside / "secret.png")
    fails("PATH_DENIED", gate.read, "../outside/secret.png")
    fails("PATH_DENIED", LocalFiles, [])


def test_region_by_bbox_and_l3_visual_crop(tmp_path):
    img = Image.new("RGB", (600, 400), (20, 25, 35))
    raw = engines.encode(img, "PNG")
    (tmp_path / "shot.png").write_bytes(raw)

    def reader(data, box=None):
        if box:
            return (box, "crop text", 0.95)
        return arrange([row("Error: EADDRINUSE :4173", 100, 40, 320)], (600, 400))

    engine = Session(tmp_path, reader=reader)
    index = engine.extract("shot.png", compact=True)
    key = index["image_id"]

    # L3 crop on an indexed region returns a small decodable PNG + crop metadata.
    meta, png = engine.region_with_image(
        key, "r01", reread=True, include_image=True, compact=True
    )
    assert png is not None
    with Image.open(io.BytesIO(png)) as cropped:
        assert cropped.size == tuple(meta["crop_size"])
        assert cropped.width < 600 and cropped.height < 400
    assert meta["crop_box"] == [32, 92, 328, 132]
    assert meta["crop"][0][2] == "crop text"

    # Arbitrary bbox outside any indexed line works with reread + include_image.
    empty_meta, empty_png = engine.region_with_image(
        key, bbox=[10, 10, 90, 60], include_image=True, compact=True
    )
    assert empty_meta["status"] == "unknown"
    assert "no_text_in_bbox" in empty_meta["unknowns"]
    assert empty_png is not None

    reread_bbox, _ = engine.region_with_image(
        key, bbox=[10, 10, 90, 60], reread=True, compact=True
    )
    assert reread_bbox["status"] == "ok"
    assert reread_bbox["crop"] == [["bbox", [10, 10, 90, 60], "crop text"]]

    # Validation errors on bad arguments and out-of-bounds bbox.
    fails("INVALID_ARGUMENT", engine.region_with_image, key)
    fails(
        "INVALID_ARGUMENT",
        engine.region_with_image,
        key,
        region_id="r01",
        bbox=[10, 10, 90, 60],
    )
    fails("REGION_NOT_FOUND", engine.region_with_image, key, bbox=[0, 0, 601, 100])
    fails("REGION_NOT_FOUND", engine.region_with_image, key, bbox=[50, 50, 50, 80])


def test_standard_redaction_and_model_eval_pipeline(tmp_path):
    from pixen.render import render_evidence

    lines = arrange([row("token=secret123 me@example.com")], (400, 200))
    std = render_evidence("img_1", lines, [], 500, compact=False, redact=True)
    assert std["redacted"] is True
    assert "secret123" not in std["evidence"][0]["text"]
    assert "me@example.com" not in std["evidence"][0]["text"]

    # Verify matched A/B/C model runner JSON parser & mock HTTP transport.
    import importlib.util

    import httpx

    spec = importlib.util.spec_from_file_location(
        "run_model_eval", "benchmarks/run_model_eval.py"
    )
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    assert mod.parse_model_json('```json\n{"answer":"4173","bbox":[1,2,3,4]}\n```') == (
        "4173",
        [1, 2, 3, 4],
    )
    assert mod.parse_model_json('{"answer": null, "bbox": null}') == (None, None)

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/api/chat"):
            return httpx.Response(
                200,
                json={
                    "message": {"content": '{"answer":"EADDRINUSE","bbox":[48,780,501,820]}'},
                    "prompt_eval_count": 77,
                },
            )
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": '{"answer":"EADDRINUSE","bbox":[48,780,501,820]}'
                        }
                    }
                ],
                "usage": {"prompt_tokens": 55},
            },
        )

    out_file = tmp_path / "ollama-smoke.json"
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        records = mod.run_eval(
            provider="ollama",
            endpoint="http://127.0.0.1:11434",
            model="qwen3-vl:4b",
            output_path=out_file,
            limit=1,
            client=client,
        )
    assert len(records) == 3
    assert {r["arm"] for r in records} == {"image", "ocr", "pixen"}
    assert all(r["rounds"] == [{"source": "usage", "input_tokens": 77}] for r in records)
    assert out_file.is_file()
