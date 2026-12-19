import io
import threading
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from pydantic import ValidationError

from pixen import engines
from pixen.core import Pixen
from pixen.desktop import create_app
from pixen.render import compact_json, estimate, render
from pixen.schemas import Config, Error, Region, Suggestion
from pixen.storage import Store


def raw(fmt="PNG"):
    return engines.encode(Image.new("RGB", (200, 100), "white"), fmt)


def observations(_):
    return [
        Region(id="r1", text="$ npm run dev", bbox=(0, 0, 150, 19), ocr_score=0.95),
        Region(
            id="r2", text="Error: 5173 端口冲突", bbox=(0, 20, 180, 39), ocr_score=0.98
        ),
        Region(id="r3", text="me@example.com", bbox=(0, 40, 150, 59), ocr_score=0.99),
    ]


@pytest.fixture
def engine(tmp_path, monkeypatch):
    monkeypatch.setattr(engines, "recognize", observations)
    return Pixen(store=Store(tmp_path / "cache"))


@pytest.fixture
def key(engine):
    return engine.ingest(raw(), "demo.png")[0].image_id


@pytest.mark.parametrize("fmt", ["PNG", "JPEG", "WEBP"])
def test_formats(fmt):
    assert engines.decode(raw(fmt)).size == (200, 100)


def test_orientation():
    exif = Image.Exif()
    exif[274] = 6
    data = io.BytesIO()
    Image.new("RGB", (60, 100)).save(data, "JPEG", exif=exif)
    assert engines.decode(data.getvalue()).size == (100, 60)


def test_invalid(monkeypatch):
    with pytest.raises(Error, match="PNG"):
        engines.decode(b"not an image")
    monkeypatch.setattr(engines, "MAX_PIXELS", 500)
    with pytest.raises(Error, match="像素"):
        engines.decode(raw())
    monkeypatch.setattr(engines, "MAX_SIZE", 1)
    with pytest.raises(Error, match="25 MiB"):
        engines.decode(raw())


def test_region(engine, key):
    doc = engine.store.get(key)
    assert doc.kind == "terminal"
    assert "5173" in engine.context(key, region_id="r2")["markdown"]
    assert "5173" not in engine.context(key, bbox=[0, 0, 200, 20])["markdown"]
    for args in (
        {"bbox": [0, 0, 201, 51]},
        {"region_id": "r9"},
        {"region_id": "r1", "bbox": [0, 0, 1, 1]},
    ):
        with pytest.raises(Error):
            engine.context(key, **args)
    text = engine.context(key, question="端口")["markdown"]
    assert "5173" in text and "npm" not in text
    assert engine.context(key, enhance=True)["warnings"] == ["语义增强未启用"]


def test_redaction(engine, key):
    engine.store.configure(Config(mask=True))
    assert "me@example.com" not in engine.context(key)["markdown"]
    assert "me@example.com" in engine.store.get(key).regions[-1].text


def test_budget(engine, key):
    doc = engine.store.get(key)
    rows = [
        Region(
            id=f"r{i}",
            text=("混合a" + "中" * i) + "!!!",
            bbox=(0, 0, 1, 1),
            ocr_score=0.88,
        )
        for i in range(130)
    ]
    for budget in (128, 140, 250, 500, 1000, 4000):
        output = render(doc, rows, budget, "standard")
        assert estimate(compact_json(output)) == output["estimated_tokens"] <= budget
        assert output["truncated"] and output["next_region"].startswith("r")
        assert all(s.endswith("!!!") for s in output["markdown"].splitlines()[1:])
    for budget in (127, 4001):
        with pytest.raises(Error):
            render(doc, rows, budget)


def test_cache(engine, key, monkeypatch):
    monkeypatch.setattr(engines, "recognize", lambda _: pytest.fail("expected cache"))
    doc, cached = Pixen(Store(engine.store.dir)).ingest(raw(), "other.png")
    assert cached and doc.image_id == key
    assert len(engine.store.history("端口")) == 1
    with engine.store.connect() as con:
        con.execute("UPDATE images SET expires=0")
    with pytest.raises(Error, match="过期"):
        engine.context(key)
    assert not engine.store.history()


def test_concurrent(engine, key):
    with ThreadPoolExecutor(4) as pool:
        assert set(
            pool.map(lambda _: engine.ingest(raw(), "a.png")[0].image_id, range(10))
        ) == {key}
    engine.store.delete(key)
    with pytest.raises(Error):
        engine.store.get(key, field="original")


def test_blank_cancel(engine, monkeypatch):
    monkeypatch.setattr(engines, "recognize", lambda _: [])
    event = threading.Event()
    event.set()
    with pytest.raises(Error, match="取消"):
        engine.ingest(raw(), "x.png", cancel=event)
    assert not engine.store.history()
    doc, _ = engine.ingest(raw(), "x.png")
    assert doc.kind == "unknown" and not doc.regions and doc.warnings


def test_roots(engine, key, tmp_path):
    root = tmp_path / "allowed"
    root.mkdir()
    denied = tmp_path / "private.png"
    denied.write_bytes(raw())
    restricted = Pixen(engine.store, root)
    for path in (denied, "https://example.com/a.png", "//server/share/image.jpg", root):
        with pytest.raises(Error):
            restricted.inspect(path)
    with pytest.raises(Error):
        restricted.context(key)
    assert Pixen(engine.store, root, True).context(key)["image_id"] == key
    allowed = root / "test.png"
    allowed.write_bytes(raw())
    assert restricted.inspect(allowed)["image_id"] != key


def test_symlink(tmp_path):
    inner = tmp_path / "inside"
    inner.mkdir()
    target = tmp_path / "outer.png"
    target.write_bytes(raw())
    link = inner / "alias.png"
    try:
        link.symlink_to(target)
    except OSError:
        pytest.skip("OS denies making a symlink")
    with pytest.raises(Error):
        engines.read_file(link, inner)


def test_config():
    for endpoint in (
        "http://example.org:8000",
        "http://localhost:0",
        "https://127.0.0.1:8888",
    ):
        with pytest.raises(ValidationError):
            Config(endpoint=endpoint)


def test_candidate(engine, key, monkeypatch):
    engine.store.configure(Config(enhanced=True))
    calls = []

    def fake(image, q, ids, cfg):
        calls.append(q)
        return Suggestion(
            text="端口已占用", reason="错误提示", status="inferred", evidence=ids
        ), None

    monkeypatch.setattr(engines, "describe", fake)
    for _ in range(2):
        output = engine.context(key, question="原因", region_id="r2", enhance=True)
        assert "5173" in output["markdown"] and "inferred" in output["markdown"]
    assert len(calls) == 1
    assert engine.store.get(key).regions[1].text == "Error: 5173 端口冲突"
    engine.store.delete()
    with engine.store.connect() as con:
        assert con.execute("SELECT count(*) FROM answers").fetchone() == (0,)


def test_timeout(engine, key, monkeypatch):
    import httpx

    def timeout(*args, **kwargs):
        raise httpx.ReadTimeout("timeout")

    monkeypatch.setattr(httpx.Client, "post", timeout)
    engine.store.configure(Config(enhanced=True))
    out = engine.context(key, enhance=True)
    assert out["warnings"] and "5173" in out["markdown"]


def test_authenticated_bridge(engine):
    with TestClient(create_app("random", engine)) as client:
        assert client.get("/status").status_code == 401
        client.headers["authorization"] = "Bearer random"
        assert (
            client.get("/status", headers={"origin": "https://example.com"}).status_code
            == 403
        )
        assert client.get("/status").status_code == 200
        data = client.post("/import/job?name=test.png", content=raw()).json()
        key = data["document"]["image_id"]
        assert client.get("/image/" + key).content == raw()
        assert (
            client.post("/context/" + key, json={"budget_tokens": 127}).status_code
            == 422
        )
        assert client.delete("/history/" + key).is_success
        assert client.get("/document/" + key).json()["code"] == "IMAGE_EXPIRED"


def test_desktop_keyword_search_and_recents(engine, key):
    second = engine.ingest(raw("JPEG"), "second.jpg")[0].image_id
    with TestClient(create_app("random", engine)) as client:
        client.headers["authorization"] = "Bearer random"
        recent = client.get("/history", params={"limit": 1}).json()
        assert [item["image_id"] for item in recent] == [second]
        match = client.get("/history", params={"limit": 1, "q": "demo"}).json()
        assert [item["image_id"] for item in match] == [key]
        assert client.get("/history?limit=0").status_code == 422
        assert len(client.get("/history").json()) == 2
        body = {"question": "ERROR: 5173", "literal": True}
        url = "/context/" + key
        assert "端口冲突" in client.post(url, json=body).json()["markdown"]
        body["question"] = "no such match"
        assert "没有匹配" in client.post(url, json=body).json()["markdown"]
        # Natural-language callers retain the original ranking fallback.
        body["literal"] = False
        assert "5173" in client.post(url, json=body).json()["markdown"]


def test_desktop_evidence_preserves_local_ids_and_masks_before_budget(
    engine, key, monkeypatch
):
    monkeypatch.setattr(engines, "recognize", lambda _: pytest.fail("must reuse OCR"))
    path = "/evidence/" + key
    with TestClient(create_app("random", engine)) as c:
        assert c.post(path, json={}).status_code == 401
        c.headers["authorization"] = "Bearer random"
        out = c.post(path, json={"question": "What error and port?"}).json()
        assert out["image_id"] == key
        assert out["ocr"] == [["r2", [0, 20, 180, 39], "Error: 5173 端口冲突"]]
        assert c.post(path, json={"budget_tokens": 2001}).status_code == 422
        engine.store.configure(Config(mask=True))
        packet = c.post(path, json={"budget_tokens": 128}).json()
        assert packet["redacted"] and "[REDACTED]" in str(packet)
        assert "me@example.com" not in str(packet)
        assert packet["est"] == estimate(compact_json(packet)) <= 128
        assert engine.store.get(key).regions[-1].text == "me@example.com"
        engine.store.delete(key)
        assert c.post(path, json={}).json()["code"] == "IMAGE_EXPIRED"


def test_desktop_evidence_reread_crop_and_compact_mcp(engine, key, monkeypatch):
    from pixen import desktop as desktop_mod

    calls = []

    def fake_scan(raw_bytes, box=None):
        calls.append(box)
        return (box, "Error: 5174 端口冲突", 0.96)

    monkeypatch.setattr(desktop_mod, "scan", fake_scan)
    with TestClient(create_app("random", engine)) as c:
        assert c.post("/evidence/" + key + "/reread", json={"region_id": "r2"}).status_code == 401
        assert c.get("/evidence/" + key + "/crop?region_id=r2").status_code == 401
        c.headers["authorization"] = "Bearer random"

        first = c.post("/evidence/" + key + "/reread", json={"region_id": "r2"}).json()
        second = c.post("/evidence/" + key + "/reread", json={"region_id": "r2"}).json()
        assert first == second
        assert len(calls) == 1
        assert first["status"] == "partial"
        assert "conflicting_readings" in first["unknowns"]
        assert first["crop"] == [["r2", [0, 20, 180, 39], "Error: 5174 端口冲突"]]

        assert (
            c.post("/evidence/" + key + "/reread", json={"region_id": "r99"}).json()["code"]
            == "REGION_NOT_FOUND"
        )

        crop_res = c.get("/evidence/" + key + "/crop?region_id=r2")
        assert crop_res.status_code == 200
        assert crop_res.headers["content-type"] == "image/png"
        assert crop_res.headers["x-content-type-options"] == "nosniff"
        with Image.open(io.BytesIO(crop_res.content)) as cropped:
            assert cropped.width > 0 and cropped.height > 0

        # Compact MCP setting defaults to True and can be persisted via /settings.
        status = c.get("/status").json()
        assert status["config"]["compact_mcp"] is True
        updated = {**status["config"], "compact_mcp": False}
        assert c.put("/settings", json=updated).json()["compact_mcp"] is False
        assert c.get("/status").json()["config"]["compact_mcp"] is False

        assert c.delete("/history/" + key).is_success
        assert c.get("/evidence/" + key + "/crop?region_id=r2").json()["code"] == "IMAGE_EXPIRED"
