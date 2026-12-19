import json
import os
import subprocess
import sys
from pathlib import Path

import pytest
from PIL import Image

from pixen.core import Pixen, doctor
from pixen.storage import Store


@pytest.mark.skipif(
    not doctor()["cpu_ready"], reason="install the cpu extra for real OCR"
)
def test_real_ocr(tmp_path):
    engine = Pixen(store=Store(tmp_path))
    root = Path("desktop/public/samples")
    for name, term in [("terminal", "5173"), ("dashboard", "概览"), ("code", "port")]:
        result = engine.inspect(root / (name + ".png"))
        assert term in result["markdown"]
        assert result["estimated_tokens"] <= 500
        doc = engine.store.get(result["image_id"])
        for r in doc.regions:
            x, y, right, bottom = r.bbox
            assert 0 <= x < right <= doc.size[0] and 0 <= y < bottom <= doc.size[1]


@pytest.mark.skipif(not doctor()["cpu_ready"], reason="requires RapidOCR CPU")
def test_extract_cli_independent_processes(tmp_path):
    def cli(path, *args):
        p = subprocess.run(
            [sys.executable, "-m", "pixen.cli", "extract", str(path), "--json", *args],
            check=True,
            capture_output=True,
            env=dict(os.environ, PIXEN_HOME=str(tmp_path / "home")),
            timeout=45,
        )
        assert not p.stderr and len(p.stdout.splitlines()) == 1
        return json.loads(p.stdout)

    first = cli("examples/terminal.png", "--question", "What error and port?")
    line = first["evidence"][0]
    assert "EADDRINUSE" in line["text"] and "4173" in line["text"]
    second = cli("examples/terminal.png", "--region", line["region_id"], "--reread")
    assert first["image_id"] != second["image_id"]
    assert second["evidence"][0] == line
    assert second["evidence"][1]["source"] == "ocr_crop"
    path = tmp_path / "blank.webp"
    Image.new("RGB", (360, 220), "white").save(path, format="WEBP")
    empty = cli(path)
    assert empty["status"] == "unknown" and not empty["evidence"]
    assert not (tmp_path / "home").exists()


@pytest.mark.skipif(not doctor()["cpu_ready"], reason="requires RapidOCR CPU")
def test_reread_keeps_whole_assignment():
    from pixen.evidence import Session

    session = Session("benchmarks/fixtures")
    try:
        out = session.extract("editor-00.png", "What is serviceName?", compact=True)
        rid, _, text = out["ocr"][0]
        check = session.region(out["image_id"], rid, reread=True, compact=True)
        assert "Aurora" in text and check["ocr"] == out["ocr"]
        assert "serviceName" in check["crop"][0][2] and "Aurora" in check["crop"][0][2]
    finally:
        session.close()


@pytest.mark.skipif(not doctor()["cpu_ready"], reason="requires RapidOCR CPU")
def test_cli_bbox_and_save_crop(tmp_path):
    crop_file = tmp_path / "r08-crop.png"
    p = subprocess.run(
        [
            sys.executable,
            "-m",
            "pixen.cli",
            "extract",
            "examples/terminal.png",
            "--region",
            "r08",
            "--reread",
            "--save-crop",
            str(crop_file),
            "--compact",
        ],
        check=True,
        capture_output=True,
        env=dict(os.environ, PIXEN_HOME=str(tmp_path / "home")),
        timeout=45,
    )
    assert not p.stderr
    data = json.loads(p.stdout)
    assert data["crop"] and "4173" in data["crop"][0][2]
    assert crop_file.is_file()
    with Image.open(crop_file) as im:
        assert list(im.size) == data["crop_size"]
        assert im.width < 1130 and im.height < 590

    box = data["ocr"][0][1]
    bbox_arg = ",".join(str(v) for v in box)
    p2 = subprocess.run(
        [
            sys.executable,
            "-m",
            "pixen.cli",
            "extract",
            "examples/terminal.png",
            "--bbox",
            bbox_arg,
            "--reread",
            "--compact",
        ],
        check=True,
        capture_output=True,
        env=dict(os.environ, PIXEN_HOME=str(tmp_path / "home")),
        timeout=45,
    )
    assert not p2.stderr
    data2 = json.loads(p2.stdout)
    assert "4173" in data2["crop"][0][2]
