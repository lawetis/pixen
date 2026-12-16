import json
import math
import re

from .engines import ERRORS
from .schemas import Error


def estimate(text):
    # Deliberately an estimate, not provider billing.
    n = sum(ch.isascii() for ch in text)
    return math.ceil(n / 4 + len(text) - n)


def compact_json(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"))


def mask(text):
    return re.sub(
        r"(?i)[\w.+-]+@[\w.-]+\.\w+|(?<!\d)1\d{10}(?!\d)|(?:password|token|api[_-]?key)\s*[:=]\s*\S+",
        "[已遮盖]",
        text,
    )


def render(
    doc, regions, budget=500, mode="compact", suggestion=None, warnings=(), redact=False
):
    if not 128 <= budget <= 4000:
        raise Error("BUDGET_INVALID", "预算应为 128–4000")
    metadata = {
        "image_id": doc.image_id,
        "kind": doc.kind,
        "size": doc.size,
        "estimated_tokens": budget,
        "tokenizer": "ascii/4+unicode",
        "truncated": True,
    }
    if warnings or doc.warnings:
        metadata["warnings"] = list(doc.warnings) + list(warnings)
    result = {**metadata, "markdown": ""}
    lines = [f"## {doc.kind} · {doc.image_id}"]
    if not regions:
        lines.append("未识别到文字" if not doc.regions else "没有匹配的区域")
    entries = []
    if suggestion:
        entries.append(
            f"[{suggestion.status} · {suggestion.source} · {','.join(suggestion.evidence)}] {suggestion.text} ({suggestion.reason})"
        )
    for r in regions:
        suffix = f" {list(r.bbox)} OCR:{r.ocr_score:.2f}" if mode == "standard" else ""
        entries.append(f"[{r.id}{suffix}] {r.text}")
    # Evidence comes first when completing a single original value.
    if suggestion and len(regions) == 1:
        entries.reverse()

    def fit(items):
        result["markdown"] = "\n".join(items)
        return estimate(compact_json(result)) <= budget

    if not fit(lines):
        lines = []
        result.pop("size", None)
    skipped = None
    for idx, item in enumerate(entries):
        if idx == len(entries) - 1 and skipped is None:
            result["truncated"] = False
        else:
            result["next_region"] = skipped or (
                regions[min(idx + 1, len(regions) - 1)].id if regions else "r1"
            )
        if idx == len(entries) - 1 and not skipped:
            result.pop("next_region", None)
        item = mask(item) if redact else item
        if fit(lines + [item]):
            lines.append(item)
        else:
            if not skipped:
                skipped = (
                    regions[max(0, idx - int(suggestion is not None))].id
                    if regions
                    else "r1"
                )
            result["truncated"] = True
            result["next_region"] = skipped
    result["truncated"] = bool(skipped)
    while not fit(lines) and lines:
        lines.pop()
        result["truncated"] = True
    if not fit(lines):
        result.pop("size", None)
        if not fit(lines):
            result["warnings"] = ["MODEL_UNAVAILABLE"]
    for _ in range(3):
        result["estimated_tokens"] = estimate(compact_json(result))
    return result


def ranked(regions, question="", *, literal=False):
    terms = re.findall(r"[a-z0-9_.-]+|[\u4e00-\u9fff]{1,2}", question.casefold())

    def score(r):
        hits = sum(1 for word in terms if word in r.text.casefold())
        return (hits, bool(ERRORS.search(r.text)), bool(re.search(r"\d", r.text)))

    if literal and question:
        # Desktop keyword searches must not label fallback rows as matches.
        hits = [r for r in regions if question.casefold() in r.text.casefold()]
    else:
        ordered = sorted(regions, key=score, reverse=True)
        if not terms or len(ordered) < 2:
            return ordered
        hits = [r for r in ordered if score(r)[0]]
        # For natural-language questions, preserve the heading and salient OCR.
        if not hits:
            return [regions[0], *[r for r in ordered if r is not regions[0]][:3]]

    # A short label can refer to a value below it (KPI cards) or to its
    # right (rows). OCR reading order alone mixes adjacent columns.
    chosen = {r.id for r in hits}
    neighbors = []
    for label in hits[:16]:
        if len(label.text) > 24 or re.search(r"\d", label.text):
            continue
        x, y, right, bottom = label.bbox
        h = bottom - y
        adjacent = []
        for r in regions:
            a, b, c, d = r.bbox
            if 0 <= b - bottom <= 3 * h and max(x, a) < min(c, right):
                adjacent.append((b - bottom + abs(x - a) / 2, r))
            if 0 <= a - right <= 10 * h and max(y, b) < min(d, bottom):
                adjacent.append((a - right + abs(y - b) / 2, r))
        if adjacent:
            near = min(
                adjacent,
                key=lambda pair: (
                    pair[0] - (h / 2 if re.search(r"\d", pair[1].text) else 0)
                ),
            )[1]
            if near.id not in chosen:
                neighbors.append(near)
                chosen.add(near.id)
    return hits + neighbors


def render_evidence(image_id, lines, missing, budget, reread=False, crop=None):
    """Budget the actual compact JSON, including metadata and the estimate itself."""
    evidence = []
    unknowns = list(missing)
    for line in lines:
        evidence.append(
            {
                "region_id": line.region_id,
                "bbox": list(line.bbox),
                "text": line.text,
                "source": "ocr_full",
            }
        )
        if line.clipped:
            unknowns.append("clipped")
        if line.score < 0.65:
            unknowns.append("low_confidence")
    if reread:
        if crop is None:
            unknowns.append("no_crop_evidence")
        else:
            box, text, _ = crop
            evidence.append(
                {
                    "region_id": lines[0].region_id,
                    "bbox": list(box),
                    "text": text,
                    "source": "ocr_crop",
                }
            )
            if text != lines[0].text:
                unknowns.append("conflicting_readings")
    unknowns = list(dict.fromkeys(unknowns))
    if "conflicting_readings" in unknowns:
        status = "partial"
    elif not lines or all(line.clipped or line.score < 0.65 for line in lines):
        status = "unknown"
    else:
        status = "partial" if unknowns else "ok"
    result = {
        "schema_version": "0.3",
        "image_id": image_id,
        "status": status,
        "evidence": [],
        "unknowns": unknowns,
        "truncated": False,
        "tokenizer": "estimated",
        "estimated_tokens": 0,
    }

    def count():
        while True:
            size = estimate(compact_json(result))
            if size == result["estimated_tokens"]:
                return size
            result["estimated_tokens"] = size

    # Keep the priority prefix only. Never slice a line, nor replace an oversized
    # top result with unrelated shorter text. Reserve space for the truncation flag.
    for item in evidence:
        result["evidence"].append(item)
        if count() > budget:
            result["evidence"].pop()
            result["truncated"] = True
            if status != "unknown" or not result["evidence"]:
                result["status"] = "partial"
            break
    while count() > budget and result["evidence"]:
        result["evidence"].pop()
    if count() > budget:
        result["unknowns"] = ["insufficient_budget"]
        result["truncated"] = True
        result["status"] = "partial"
        count()
    return result
