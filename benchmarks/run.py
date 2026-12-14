"""CPU OCR retrieval benchmark. No external models, no image-token baseline."""

import json
import platform
from collections import defaultdict
from pathlib import Path
from statistics import median
from tempfile import TemporaryDirectory
from time import perf_counter

from pixen.core import Pixen, doctor
from pixen.render import estimate
from pixen.storage import Store

here = Path(__file__).resolve().parent
source = here / "generated"


def benchmark(engine):
    rows = []
    for sample in json.loads((source / "labels.json").read_text("utf8")):
        path = source / sample["path"]
        start = perf_counter()
        initial = engine.inspect(path)
        cold = round((perf_counter() - start) * 1000)
        doc = engine.store.get(initial["image_id"])
        text = "\n".join(r.text for r in doc.regions)
        for question, answer in sample["qa"]:
            start = perf_counter()
            out = engine.context(doc.image_id, question, 128)
            elapsed = round((perf_counter() - start) * 1000, 2)

            def found(value, answer=answer):
                return str(answer).lower() in value.lower()

            rows.append(
                {
                    "group": sample["kind"],
                    "path": path.name,
                    "question": question,
                    "answer": answer,
                    "ocr_hit": found(text),
                    "compact_hit": found(initial["markdown"]),
                    "query_hit": found(out["markdown"]),
                    "ocr_tokens": estimate(text),
                    "compact_tokens": initial["estimated_tokens"],
                    "query_tokens": out["estimated_tokens"],
                    "inspect_ms": cold,
                    "query_ms": elapsed,
                }
            )
        if len(rows) % 20 == 0:
            print(len(rows) // 2, "images", flush=True)
    report = {
        "engine": doctor(),
        "cpu": platform.processor(),
        "python": platform.python_version(),
        "method": "Synthetic answer substring recall, not QA accuracy; estimated tokens, no provider billing. Cold includes first load. Query budget 128, compact 500.",
        "first_inspect_ms": rows[0]["inspect_ms"],
        "groups": {},
    }
    groups = defaultdict(list)
    for r in rows:
        groups[r["group"]].append(r)
    for name, group in groups.items():
        stats = {
            k + "_median": median(r[k] for r in group)
            for k in (
                "ocr_tokens",
                "compact_tokens",
                "query_tokens",
                "inspect_ms",
                "query_ms",
            )
        }
        stats.update(
            {
                k: sum(r[k] for r in group) / len(group)
                for k in ("ocr_hit", "compact_hit", "query_hit")
            }
        )
        report["groups"][name] = {"questions": len(group), **stats}
    (source / "measurements.json").write_text(
        json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf8"
    )
    (here / "report.json").write_text(
        json.dumps(report, indent=2) + "\n", encoding="utf8"
    )
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    with TemporaryDirectory() as home:
        benchmark(Pixen(store=Store(home)))
