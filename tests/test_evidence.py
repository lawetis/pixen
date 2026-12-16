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
