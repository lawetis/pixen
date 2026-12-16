import hashlib
import json
import threading
import time
from importlib import metadata
from pathlib import Path

from . import engines
from .render import ranked, render
from .schemas import OCR, VERSION, Document, Error
from .storage import Store


def sha(value):
    return hashlib.sha256(value).hexdigest()


def doctor():
    packages = {}
    for item in ("rapidocr-onnxruntime", "onnxruntime", "mcp", "pillow"):
        try:
            packages[item] = metadata.version(item)
        except metadata.PackageNotFoundError:
            packages[item] = None
    return {"cpu_ready": all(packages.values()), "versions": packages}


def intersects(a, b):
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


class Pixen:
    def __init__(self, store=None, root=None, desktop_access=False):
        self.store = store or Store()
        self.root = engines.local(root) if root is not None else None
        if self.root and not self.root.is_dir():
            raise Error("PATH_DENIED", "允许路径必须是目录")
        self.scopes = None if not self.root else {str(self.root)}
        if self.root and desktop_access:
            self.scopes.add("desktop")
        self.lock = threading.Lock()

    def ingest(self, raw, name, scope="desktop", cancel=None):
        start = time.perf_counter()
        config = self.store.config()
        digest = sha(raw)
        revision = sha(f"{VERSION}|{OCR}|pipeline-1|{scope}".encode())
        key = "img_" + sha((digest + revision).encode())[:24]
        try:
            return self.store.get(key, self.scopes), True
        except Error as e:
            if e.data["code"] != "IMAGE_EXPIRED":
                raise
        if not self.lock.acquire(timeout=6):
            raise Error("BUSY", "引擎繁忙，请稍后再试")
        try:
            image = engines.decode(raw)
            regions = engines.recognize(image)
            if cancel and cancel.is_set():
                raise Error("CANCELLED", "已取消")
            kind = engines.classify(regions)
            now = time.time()
            doc = Document(
                image_id=key,
                engine=OCR,
                image_hash=digest,
                config_hash=revision,
                name=Path(name).name[:240],
                size=image.size,
                kind=kind,
                regions=regions,
                warnings=[] if regions else ["未识别到文字"],
                created_at=now,
                expires_at=now + config.ttl_hours * 3600,
                elapsed_ms=round(1000 * (time.perf_counter() - start)),
            )
            image.thumbnail((200, 140))
            self.store.save(doc, scope, raw, engines.encode(image, "JPEG"), config)
            return doc, False
        finally:
            self.lock.release()

    def inspect(self, path, question="", budget_tokens=500, mode="compact"):
        raw, p = engines.read_file(path, self.root)
        doc, _ = self.ingest(raw, p.name, str(self.root or p.parent))
        return self.context(doc.image_id, question, budget_tokens, mode=mode)

    def context(
        self,
        image_id,
        question="",
        budget_tokens=500,
        region_id=None,
        bbox=None,
        enhance=False,
        mode="compact",
        redact=None,
        literal=False,
    ):
        doc = self.store.get(image_id, self.scopes)
        config = self.store.config()
        if region_id is not None and bbox is not None:
            raise Error("REGION_NOT_FOUND", "区域 ID 和坐标只能指定一个")
        selected = doc.regions
        if region_id is not None:
            selected = [r for r in selected if r.id == region_id]
            if not selected:
                raise Error("REGION_NOT_FOUND", "区域不存在")
            bbox = selected[0].bbox
        elif bbox is not None:
            x, y, r, b = bbox
            if not 0 <= x < r <= doc.size[0] or not 0 <= y < b <= doc.size[1]:
                raise Error("REGION_NOT_FOUND", "坐标超出原图范围")
            selected = [r for r in selected if intersects(r.bbox, bbox)]
        if not bbox or question:
            selected = ranked(selected, question, literal=literal)
        candidate = None
        warnings = []
        if enhance and not config.enhanced:
            warnings.append("语义增强未启用")
        elif enhance:
            query_hash = sha(
                json.dumps(
                    [config.endpoint, config.model, bbox, question, region_id]
                ).encode()
            )
            candidate = self.store.answer(image_id, query_hash)
            if candidate is None:
                image = engines.decode(
                    self.store.get(image_id, self.scopes, "original")
                )
                if bbox:
                    image = image.crop(bbox)
                candidate, warning = engines.describe(
                    image, question, [r.id for r in selected], config
                )
                if warning:
                    warnings.append(warning)
                if candidate:
                    self.store.save_answer(image_id, query_hash, candidate, config)
        return render(
            doc,
            selected,
            budget_tokens,
            mode,
            candidate,
            warnings,
            config.mask if redact is None else redact,
        )
