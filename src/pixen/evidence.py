"""State shared by extract and region, scoped to one CLI or MCP session."""

import hashlib
import io
import secrets
from collections import OrderedDict
from contextlib import contextmanager
from dataclasses import dataclass, field
from threading import Lock
from time import monotonic

from PIL import Image

from . import engines
from .ingest import LocalFiles
from .ocr import CPU
from .rank import select
from .regions import Line, visual_crop
from .render import render_evidence
from .schemas import OCR, Error

REVISION = f"{OCR}|exif-rgb-v1|rows-v1|pad12-x2-contrast1-line2".encode()


def _image_size(raw: bytes) -> tuple[int, int] | None:
    """Read EXIF-corrected pixel dimensions without decoding the full bitmap."""
    try:
        with Image.open(io.BytesIO(raw), formats=("PNG", "JPEG", "WEBP")) as im:
            w, h = im.size
            if im.getexif().get(274) in (5, 6, 7, 8):
                return (h, w)
            return (w, h)
    except Exception:  # noqa: BLE001 - mocked unit-test inputs may be non-image bytes
        return None


def _intersects(a, b) -> bool:
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def _normalize_bbox(value, size: tuple[int, int] | None) -> tuple[int, int, int, int]:
    if not isinstance(value, (list, tuple)) or len(value) != 4:
        raise Error("INVALID_ARGUMENT", "bbox must be four integers [x1, y1, x2, y2].")
    if any(type(v) is not int for v in value):
        raise Error("INVALID_ARGUMENT", "bbox coordinates must be integers.")
    x1, y1, x2, y2 = value
    if x1 < 0 or y1 < 0 or x1 >= x2 or y1 >= y2:
        raise Error(
            "REGION_NOT_FOUND",
            "bbox must satisfy 0 <= x1 < x2 and 0 <= y1 < y2 within the image.",
        )
    if size is not None and (x2 > size[0] or y2 > size[1]):
        raise Error(
            "REGION_NOT_FOUND",
            f"bbox exceeds image dimensions ({size[0]}x{size[1]}).",
        )
    return (x1, y1, x2, y2)


@dataclass
class Entry:
    image_id: str
    raw: bytes
    lines: list[Line]
    used: float
    size: tuple[int, int] | None = None
    crops: dict = field(default_factory=dict)

    @property
    def cost(self):
        # Include a conservative allowance for coordinates, strings and Python objects.
        return (
            len(self.raw)
            + 512
            + sum(768 + 4 * len(r.text) for r in self.lines)
            + sum(512 + (4 * len(c[1]) if c else 0) for c in self.crops.values())
        )


def check_budget(value):
    if type(value) is not int or not 128 <= value <= 2000:
        raise Error("BUDGET_INVALID", "Use an integer budget between 128 and 2000.")


class Session:
    def __init__(
        self,
        root=None,
        *,
        reader=None,
        capacity=8,
        max_bytes=128 * 1024**2,
        ttl=1800,
        clock=monotonic,
    ):
        self.files = LocalFiles(root)
        self.reader = reader or CPU()
        self.capacity = capacity
        self.max_bytes = max_bytes
        self.ttl = ttl
        self.clock = clock
        self.cache = OrderedDict()
        self.lock = Lock()

    def close(self):
        with self.lock:
            self.cache.clear()
            if isinstance(self.reader, CPU):
                self.reader.close()

    def _expire(self):
        now = self.clock()
        while self.cache and now - next(iter(self.cache.values())).used >= self.ttl:
            self.cache.popitem(last=False)

    def reap(self):
        if self.lock.acquire(blocking=False):
            try:
                self._expire()
            finally:
                self.lock.release()

    def _bound(self):
        used = sum(entry.cost for entry in self.cache.values())
        while self.cache and (len(self.cache) > self.capacity or used > self.max_bytes):
            used -= self.cache.popitem(last=False)[1].cost

    @contextmanager
    def _request(self, budget):
        check_budget(budget)
        if not self.lock.acquire(blocking=False):
            raise Error("BUSY", "One image at a time. Retry after the current request.")
        try:
            self._expire()
            yield
        finally:
            self.lock.release()

    def _index_raw(self, raw: bytes) -> Entry:
        key = hashlib.sha256(REVISION + raw).digest()
        entry = self.cache.get(key)
        if entry is None:
            lines = self.reader(raw)
            # A decimal run tokenizes more consistently than mixed hex.
            # Keep all 64 random bits and the opaque, session-local ID.
            image_id = f"img_{secrets.randbits(64):020d}"
            entry = Entry(
                image_id,
                raw,
                lines,
                self.clock(),
                size=_image_size(raw),
            )
            if entry.cost > self.max_bytes:
                raise Error(
                    "IMAGE_TOO_LARGE",
                    "The recognized image exceeds the session limit.",
                )
            self.cache[key] = entry
        self.cache.move_to_end(key)
        entry.used = self.clock()
        self._bound()
        return entry

    def extract_bytes_with_image(
        self,
        raw: bytes,
        question="",
        budget_tokens=500,
        *,
        region_id=None,
        bbox=None,
        reread=False,
        include_image=False,
        compact=False,
    ) -> tuple[dict, bytes | None]:
        with self._request(budget_tokens):
            target_count = int(bool(question)) + int(region_id is not None) + int(
                bbox is not None
            )
            if (
                len(question) > 2000
                or target_count > 1
                or ((reread or include_image) and region_id is None and bbox is None)
            ):
                raise Error(
                    "INVALID_ARGUMENT",
                    "Choose a question (up to 2000 characters), a region ID, or a bbox. Reread and crop export require a region or bbox.",
                )
            entry = self._index_raw(raw)
            if region_id is not None or bbox is not None:
                return self._inspect_region(
                    entry,
                    region_id=region_id,
                    bbox=bbox,
                    reread=reread,
                    include_image=include_image,
                    budget=budget_tokens,
                    compact=compact,
                )
            lines, unknowns = select(entry.lines, question)
            return (
                render_evidence(
                    entry.image_id, lines, unknowns, budget_tokens, compact=compact
                ),
                None,
            )

    def extract_bytes(
        self,
        raw: bytes,
        question="",
        budget_tokens=500,
        *,
        region_id=None,
        bbox=None,
        reread=False,
        compact=False,
    ) -> dict:
        result, _ = self.extract_bytes_with_image(
            raw,
            question,
            budget_tokens,
            region_id=region_id,
            bbox=bbox,
            reread=reread,
            include_image=False,
            compact=compact,
        )
        return result

    def extract_with_image(
        self,
        path,
        question="",
        budget_tokens=500,
        *,
        region_id=None,
        bbox=None,
        reread=False,
        include_image=False,
        compact=False,
    ) -> tuple[dict, bytes | None]:
        with self._request(budget_tokens):
            target_count = int(bool(question)) + int(region_id is not None) + int(
                bbox is not None
            )
            if (
                len(question) > 2000
                or target_count > 1
                or ((reread or include_image) and region_id is None and bbox is None)
            ):
                raise Error(
                    "INVALID_ARGUMENT",
                    "Choose a question (up to 2000 characters), a region ID, or a bbox. Reread and crop export require a region or bbox.",
                )
            raw = self.files.read(path)
            entry = self._index_raw(raw)
            if region_id is not None or bbox is not None:
                return self._inspect_region(
                    entry,
                    region_id=region_id,
                    bbox=bbox,
                    reread=reread,
                    include_image=include_image,
                    budget=budget_tokens,
                    compact=compact,
                )
            lines, unknowns = select(entry.lines, question)
            return (
                render_evidence(
                    entry.image_id, lines, unknowns, budget_tokens, compact=compact
                ),
                None,
            )

    def extract(
        self,
        path,
        question="",
        budget_tokens=500,
        *,
        region_id=None,
        bbox=None,
        reread=False,
        compact=False,
    ):
        result, _ = self.extract_with_image(
            path,
            question,
            budget_tokens,
            region_id=region_id,
            bbox=bbox,
            reread=reread,
            include_image=False,
            compact=compact,
        )
        return result

    def region_with_image(
        self,
        image_id,
        region_id=None,
        reread=False,
        budget_tokens=500,
        *,
        bbox=None,
        include_image=False,
        compact=False,
    ) -> tuple[dict, bytes | None]:
        with self._request(budget_tokens):
            if (region_id is None) == (bbox is None):
                raise Error(
                    "INVALID_ARGUMENT",
                    "Provide either region_id or bbox, not both.",
                )
            for key, entry in self.cache.items():
                if entry.image_id == image_id:
                    self.cache.move_to_end(key)
                    entry.used = self.clock()
                    return self._inspect_region(
                        entry,
                        region_id=region_id,
                        bbox=bbox,
                        reread=reread,
                        include_image=include_image,
                        budget=budget_tokens,
                        compact=compact,
                    )
            raise Error(
                "IMAGE_EXPIRED",
                "Session ID expired. Run pixen_extract again with the original file.",
            )

    def region(
        self,
        image_id,
        region_id=None,
        reread=False,
        budget_tokens=500,
        *,
        bbox=None,
        compact=False,
    ):
        result, _ = self.region_with_image(
            image_id,
            region_id,
            reread,
            budget_tokens,
            bbox=bbox,
            include_image=False,
            compact=compact,
        )
        return result

    def _inspect_region(
        self,
        entry: Entry,
        *,
        region_id=None,
        bbox=None,
        reread=False,
        include_image=False,
        budget=500,
        compact=False,
    ) -> tuple[dict, bytes | None]:
        if region_id is not None:
            line = next((r for r in entry.lines if r.region_id == region_id), None)
            if line is None:
                raise Error(
                    "REGION_NOT_FOUND",
                    "List regions by extracting the file without a question, then use a listed ID.",
                )
            lines = [line]
            target_box = line.bbox
            crop_key = region_id
            missing = []
            region_label = region_id
        else:
            target_box = _normalize_bbox(bbox, entry.size)
            lines = [r for r in entry.lines if _intersects(r.bbox, target_box)]
            crop_key = target_box
            missing = ["no_text_in_bbox"] if (not lines and not reread) else []
            region_label = "bbox"

        if reread and crop_key not in entry.crops:
            entry.crops[crop_key] = self.reader(entry.raw, target_box)
            entry.used = self.clock()
            self._bound()

        png_bytes = None
        crop_box = None
        crop_size = None
        if include_image:
            image = engines.decode(entry.raw)
            tile, crop_box = visual_crop(image, target_box)
            crop_size = tile.size
            png_bytes = engines.encode(tile, "PNG")

        payload = render_evidence(
            entry.image_id,
            lines,
            missing,
            budget,
            reread,
            entry.crops.get(crop_key),
            compact=compact,
            region_label=region_label,
            crop_box=crop_box,
            crop_size=crop_size,
        )
        return payload, png_bytes
