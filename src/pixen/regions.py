"""Reading order, geometric grouping and crop coordinates, never inferred text."""

from dataclasses import dataclass
from math import ceil, floor

from PIL import Image, ImageOps

from .schemas import BBox, Region


@dataclass(frozen=True, slots=True)
class Line:
    region_id: str
    bbox: BBox
    text: str
    score: float
    group: int
    clipped: bool


def overlap(a, b, axis):
    return max(0, min(a[axis + 2], b[axis + 2]) - max(a[axis], b[axis]))


def arrange(
    regions: list[Region], size: tuple[int, int], *, keep_ids=False
) -> list[Line]:
    # Keep every OCR line independently addressable, even within a block.
    ordered = sorted(regions, key=lambda r: (r.bbox[1], r.bbox[0], r.bbox[3:], r.text))
    rows = []
    for r in ordered:
        box = r.bbox
        if not rows or overlap(box, rows[-1][0].bbox, 1) < (box[3] - box[1]) * 0.5:
            rows.append([])
        rows[-1].append(r)
    lines = []
    for row in rows:
        for r in sorted(row, key=lambda r: r.bbox[0]):
            x, y, right, bottom = r.bbox
            group = len(lines)
            for prior in reversed(lines[-32:]):
                a, b, c, d = prior.bbox
                if 0 <= y - d <= 2.4 * max(d - b, bottom - y) and overlap(
                    prior.bbox, r.bbox, 0
                ) >= 0.4 * min(right - x, c - a):
                    group = prior.group
                    break
            clipped = min(x, y, size[0] - right, size[1] - bottom) <= 2
            lines.append(
                Line(
                    r.id if keep_ids else f"r{len(lines) + 1:02d}",
                    r.bbox,
                    r.text,
                    r.ocr_score,
                    group,
                    clipped,
                )
            )
    return lines


def crop(image, box):
    x, y, r, b = box
    pad = max(3, min(12, (b - y) // 5))
    bounds = (
        max(0, x - pad),
        max(0, y - pad),
        min(image.width, r + pad),
        min(image.height, b + pad),
    )
    tile = image.crop(bounds)
    w, h = tile.size
    factor = min(2, max(1, (4_000_000 / (w * h)) ** 0.5))
    if factor > 1:
        tile = tile.resize((int(w * factor), int(h * factor)), Image.Resampling.LANCZOS)
    tile = ImageOps.autocontrast(tile, cutoff=1)
    return tile, bounds


def visual_crop(image, box, *, pad=12, max_side=1024):
    """Return a clean padded crop of original pixels for explicit visual inspection."""
    x, y, r, b = box
    margin = max(4, min(pad, max((b - y) // 3, 6)))
    bounds = (
        max(0, x - margin),
        max(0, y - margin),
        min(image.width, r + margin),
        min(image.height, b + margin),
    )
    tile = image.crop(bounds)
    if max(tile.size) > max_side:
        tile.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    return tile, bounds


def remap(box, bounds, size):
    x, y, r, b = bounds
    sx, sy = (r - x) / size[0], (b - y) / size[1]
    return (
        x + floor(box[0] * sx),
        y + floor(box[1] * sy),
        min(r, x + ceil(box[2] * sx)),
        min(b, y + ceil(box[3] * sy)),
    )
