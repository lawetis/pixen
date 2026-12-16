"""Fixed v0.3 evidence retrieval and optional offline, matched A/B/C scoring."""

import argparse
import hashlib
import json
import platform
import re
import subprocess
from pathlib import Path
from statistics import median
from time import perf_counter

from pixen.core import doctor
from pixen.evidence import Session
from pixen.regions import overlap
from pixen.render import compact_json, estimate

HERE = Path(__file__).resolve().parent
FIXTURES = HERE / "fixtures"
CASES = json.loads((FIXTURES / "cases.json").read_text("utf8"))
ARMS = ("image", "ocr", "pixen")


def dump(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(value, ensure_ascii=False, indent=2) + "\n",
        encoding="utf8",
        newline="\n",
    )


def matches(text, value):
    return bool(re.search(r"(?<!\w)" + re.escape(value) + r"(?!\w)", text))


def located(box, gold):
    if not box or not gold:
        return False
    inter = overlap(box, gold, 0) * overlap(box, gold, 1)

    def area(b):
        return (b[2] - b[0]) * (b[3] - b[1])

    return inter / max(1, area(box) + area(gold) - inter) >= 0.4


def timed(fn, *args, **kwargs):
    start = perf_counter()
    result = fn(*args, **kwargs)
    return result, round(1000 * (perf_counter() - start), 2)


def summarize(rows):
    answered = [r for r in rows if r["answerable"]]
    unknown = [r for r in rows if not r["answerable"]]

    def ratio(items, field):
        return (
            round(sum(bool(r[field]) for r in items) / len(items), 4) if items else None
        )

    return {
        "questions": len(rows),
        "answerable": len(answered),
        "ocr_literal_recall": ratio(answered, "ocr_hit"),
        "pixen_literal_recall": ratio(answered, "pixen_hit"),
        "pixen_grounded_recall": ratio(answered, "box_hit"),
        "unknown_on_answerable": ratio(answered, "unknown"),
        "nonunknown_on_unanswerable": ratio(unknown, "nonunknown"),
        "ocr_estimate_median": median(r["ocr_tokens"] for r in rows),
        "pixen_estimate_median": median(r["pixen_tokens"] for r in rows),
        "query_ms_median": median(r["query_ms"] for r in rows),
    }


def tasks():
    for case in CASES:
        for index, task in enumerate(case["tasks"]):
            yield f"{case['path']}:{index}", case, task


def costs(rows, suffix):
    def saving(ref):
        pairs = [
            (r[ref + suffix], r["pixen" + suffix]) for r in rows if r[ref + suffix]
        ]
        return round(median(100 * (1 - b / a) for a, b in pairs), 2) if pairs else None

    return {
        "ocr_median": median(r["ocr" + suffix] for r in rows),
        "standard_median": median(r["standard" + suffix] for r in rows),
        "compact_median": median(r["pixen" + suffix] for r in rows),
        "paired_saving_vs_ocr_pct": saving("ocr"),
        "paired_saving_vs_standard_pct": saving("standard"),
    }


def compare(rows, payloads, o200k):
    counters = {"estimated": "_tokens"}
    if o200k:
        # Explicit offline opt-in. No installation, external calls or provider keys.
        program = """
            const { encode } = require('gpt-tokenizer/encoding/o200k_base');
            const items = JSON.parse(require('node:fs').readFileSync(0,'utf8'));
            console.log(JSON.stringify(items.map(group => group.map(s => encode(s).length))));
        """
        output = subprocess.check_output(
            ["node", "-e", program], input=compact_json(payloads).encode("utf8")
        )
        for row, counts in zip(rows, json.loads(output), strict=True):
            row["ocr_bpe"], row["standard_bpe"], row["pixen_bpe"] = counts
        counters["o200k_base"] = "_bpe"
    groups = {"all": rows}
    for key in ("kind", "split"):
        for value in sorted({r[key] for r in rows}):
            groups[value] = [r for r in rows if r[key] == value]
    return {
        label: {name: costs(items, suffix) for name, items in groups.items()}
        for label, suffix in counters.items()
    }


def measure(export, compact=False, o200k=False):
    session = Session(FIXTURES)
    rows = []
    packets = []
    payloads = []
    cold = []
    try:
        for key, case, task in tasks():
            path = case["path"]
            if key.endswith(":0"):
                if (
                    hashlib.sha256((FIXTURES / path).read_bytes()).hexdigest()
                    != case["sha256"]
                ):
                    raise ValueError("Fixture drift: " + path)
                _, elapsed = timed(session.extract, path)
                cold.append(elapsed)
                entry = next(reversed(session.cache.values()))
                full = "\n".join(line.text for line in entry.lines)
            out, latency = timed(
                session.extract, path, task["question"], compact=compact
            )
            if compact:
                standard = session.extract(path, task["question"])
                evidence = [
                    {"region_id": rid, "bbox": box, "text": text, "source": "ocr_full"}
                    for rid, box, text in out["ocr"]
                ]
                # Fixed 500-token corpus fits both forms: detect any silent drops.
                if (
                    standard["evidence"] != evidence
                    or standard["image_id"] != out["image_id"]
                    or standard["status"] != out["status"]
                    or standard["unknowns"] != out.get("unknowns", [])
                    or standard["truncated"]
                    or out.get("truncated")
                    or estimate(compact_json(out)) != out["est"]
                ):
                    raise ValueError("Unexpected evidence difference: " + key)
                payloads.append([full, compact_json(standard), compact_json(out)])
            else:
                evidence = out["evidence"]
            expected = task["expected"]
            hits = [r for r in evidence if expected and matches(r["text"], expected)]
            rows.append(
                {
                    "id": key,
                    "kind": case["kind"],
                    "split": case["split"],
                    "answerable": expected is not None,
                    "ocr_hit": bool(expected and matches(full, expected)),
                    "pixen_hit": bool(hits),
                    "box_hit": any(located(r["bbox"], task["box"]) for r in hits),
                    "unknown": out["status"] == "unknown",
                    "nonunknown": out["status"] != "unknown",
                    "ocr_tokens": estimate(full),
                    "pixen_tokens": estimate(compact_json(out)),
                    "index_ms": elapsed,
                    "query_ms": latency,
                }
            )
            if compact:
                rows[-1]["standard_tokens"] = estimate(payloads[-1][1])
            if export:
                for arm in ARMS:
                    packets.append(
                        {
                            "id": key,
                            "arm": arm,
                            "question": task["question"],
                            "payload": {
                                "image": "fixtures/" + path,
                                "ocr": full,
                                "pixen": compact_json(out),
                            }[arm],
                        }
                    )
    finally:
        session.close()
    if export:
        dump(export, packets)
    report = {
        "method": "Single-pass retrieval, no LLM, no crop. Exact visible literal + IoU >= 0.4. Tokens estimated on complete text payloads only; no image token estimate.",
        "python": platform.python_version(),
        "os": platform.system(),
        "cpu": platform.processor(),
        "versions": doctor()["versions"],
        "images": len(cold),
        "cold_ms": cold[0],
        "warm_1080p_ms_median": median(cold[1:]),
        "all": summarize(rows),
        "splits": {
            s: summarize([r for r in rows if r["split"] == s])
            for s in ("dev", "heldout")
        },
        "failures": [
            r["id"]
            for r in rows
            if (not r["box_hit"] or r["unknown"])
            and r["answerable"]
            or (not r["answerable"] and r["nonunknown"])
        ],
        "rows": rows,
    }
    if compact:
        report["method"] = (
            "Single-pass retrieval, no LLM or crop. Exact literal and IoU >= 0.4. "
            "The same 500-token query and index for both JSON formats. Compared every row, "
            "ID, bbox, status and reason. Payload only; excludes prompts, schemas and images."
        )
        report["comparison"] = compare(rows, payloads, o200k)
    dump(HERE / ("compact-report.json" if compact else "evidence-report.json"), report)
    print(compact_json({k: v for k, v in report.items() if k != "rows"}))


def score(path):
    """Score externally supplied complete runs, keeping actual and estimated usage separate."""
    samples = json.loads(path.read_text("utf8"))
    indexed = {(s["id"], s["arm"]): s for s in samples}
    if len(samples) != len(indexed) or set(indexed) != {
        (k, a) for k, _, _ in tasks() for a in ARMS
    }:
        raise ValueError("Provide one record for each task and arm.")
    configs = {(s["model"], s["output_limit"], s["mode"]) for s in samples}
    if len(configs) != 1 or samples[0]["mode"] not in ("fixed", "client"):
        raise ValueError("Use one model, output limit and mode per report.")
    groups = {a: [] for a in ARMS}
    for key, case, task in tasks():
        for arm in ARMS:
            record = indexed[key, arm]
            unknown = record["answer"] is None
            expected = task["expected"]
            rereads = record.get("rereads", 0)
            if rereads not in (0, 1) or (
                rereads and (arm != "pixen" or record["mode"] == "fixed")
            ):
                raise ValueError("Only client Pixen runs permit one reread.")
            rounds = record["rounds"]
            if not rounds or any(
                r["source"] not in ("usage", "estimate", "unavailable") for r in rounds
            ):
                raise ValueError("Label every round's token source.")
            totals = {}
            for source in ("usage", "estimate"):
                totals[source] = (
                    sum(r["input_tokens"] for r in rounds)
                    if all(r["source"] == source for r in rounds)
                    else None
                )
            groups[arm].append(
                {
                    "id": key,
                    "split": case["split"],
                    "answerable": expected is not None,
                    "correct": record["answer"] == expected,
                    "unknown": unknown,
                    "nonunknown": not unknown,
                    "grounded": located(record.get("bbox"), task["box"]),
                    "ms": record["elapsed_ms"],
                    **totals,
                }
            )
    results = {}
    for arm, rows in groups.items():
        answerable = [r for r in rows if r["answerable"]]
        hidden = [r for r in rows if not r["answerable"]]
        results[arm] = {
            "accuracy": sum(r["correct"] for r in rows) / len(rows),
            "unknown_rate": sum(r["unknown"] for r in answerable) / len(answerable),
            "guess_rate": sum(r["nonunknown"] for r in hidden) / len(hidden),
            "support_hit": sum(r["grounded"] for r in answerable) / len(answerable),
            "ms_median": median(r["ms"] for r in rows),
            "failures": [r["id"] for r in rows if not r["correct"]],
        }
        for source in ("usage", "estimate"):
            counts = [r[source] for r in rows if r[source] is not None]
            results[arm][source] = {
                "n": len(counts),
                "median": median(counts) if counts else None,
            }
    differences = {}
    for other in ("image", "ocr"):
        diff = {
            "accuracy_delta_pp": 100
            * (results["pixen"]["accuracy"] - results[other]["accuracy"])
        }
        for source in ("usage", "estimate"):
            pairs = [
                (p[source], q[source])
                for p, q in zip(groups["pixen"], groups[other], strict=True)
                if p[source] is not None and q[source]
            ]
            diff[source] = {
                "n": len(pairs),
                "median_delta_tokens": median(p - q for p, q in pairs)
                if pairs
                else None,
                "median_saving_pct": median(100 * (q - p) / q for p, q in pairs)
                if pairs
                else None,
            }
        differences[other] = diff
    report = {
        "model_limit_mode": list(configs.pop()),
        "summary": results,
        "pixen_vs": differences,
        "rows": groups,
    }
    dump(path.with_suffix(".scores.json"), report)
    print(compact_json(results))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--export", type=Path)
    mode.add_argument("--score", type=Path)
    parser.add_argument(
        "--compact",
        action="store_true",
        help="Compare grouped and standard evidence on the same OCR index.",
    )
    parser.add_argument(
        "--o200k",
        action="store_true",
        help="Also count compact comparisons with local gpt-tokenizer.",
    )
    args = parser.parse_args()
    if args.o200k and not args.compact or args.compact and args.score:
        parser.error("--o200k requires --compact; neither option applies to --score")
    if args.score:
        score(args.score)
    else:
        measure(args.export, args.compact, args.o200k)
