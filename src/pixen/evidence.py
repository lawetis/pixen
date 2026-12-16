"""State shared by extract and region, scoped to one CLI or MCP session."""

import hashlib
import secrets
from collections import OrderedDict
from contextlib import contextmanager
from dataclasses import dataclass, field
from threading import Lock
from time import monotonic

from .ingest import LocalFiles
from .ocr import CPU
from .rank import select
from .regions import Line
from .render import render_evidence
from .schemas import OCR, Error

REVISION = f"{OCR}|exif-rgb-v1|rows-v1|pad12-x2-contrast1-line2".encode()


@dataclass
class Entry:
    image_id: str
    raw: bytes
    lines: list[Line]
    used: float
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

    def extract(
        self,
        path,
        question="",
        budget_tokens=500,
        *,
        region_id=None,
        reread=False,
        compact=False,
    ):
        with self._request(budget_tokens):
            if (
                len(question) > 2000
                or (reread and not region_id)
                or (region_id and question)
            ):
                raise Error(
                    "INVALID_ARGUMENT",
                    "Choose a question (up to 2000 characters) or a region ID. Reread requires a region.",
                )
            raw = self.files.read(path)
            key = hashlib.sha256(REVISION + raw).digest()
            entry = self.cache.get(key)
            if entry is None:
                lines = self.reader(raw)
                # A decimal run tokenizes more consistently than mixed hex.
                # Keep all 64 random bits and the opaque, session-local ID.
                image_id = f"img_{secrets.randbits(64):020d}"
                entry = Entry(image_id, raw, lines, self.clock())
                if entry.cost > self.max_bytes:
                    raise Error(
                        "IMAGE_TOO_LARGE",
                        "The recognized image exceeds the session limit.",
                    )
                self.cache[key] = entry
            self.cache.move_to_end(key)
            entry.used = self.clock()
            self._bound()
            if region_id is not None:
                return self._one(entry, region_id, reread, budget_tokens, compact)
            lines, unknowns = select(entry.lines, question)
            return render_evidence(
                entry.image_id, lines, unknowns, budget_tokens, compact=compact
            )

    def region(
        self, image_id, region_id, reread=False, budget_tokens=500, *, compact=False
    ):
        with self._request(budget_tokens):
            for key, entry in self.cache.items():
                if entry.image_id == image_id:
                    self.cache.move_to_end(key)
                    entry.used = self.clock()
                    return self._one(entry, region_id, reread, budget_tokens, compact)
            raise Error(
                "IMAGE_EXPIRED",
                "Session ID expired. Run pixen_extract again with the original file.",
            )

    def _one(self, entry, region_id, reread, budget, compact):
        line = next((r for r in entry.lines if r.region_id == region_id), None)
        if line is None:
            raise Error(
                "REGION_NOT_FOUND",
                "List regions by extracting the file without a question, then use a listed ID.",
            )
        if reread and region_id not in entry.crops:
            entry.crops[region_id] = self.reader(entry.raw, line.bbox)
            entry.used = self.clock()
            self._bound()
        return render_evidence(
            entry.image_id,
            [line],
            [],
            budget,
            reread,
            entry.crops.get(region_id),
            compact=compact,
        )
