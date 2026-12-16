"""One persistent, terminable CPU worker per session. No files or HTTP."""

import json
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict

from . import engines
from .regions import Line, arrange, crop, overlap, remap
from .schemas import Error


def scan(raw, box=None):
    image = engines.decode(raw)
    if box is None:
        return arrange(engines.recognize(image), image.size)
    tile, bounds = crop(image, box)
    candidates = []
    # Bound the width of the recognizer's aspect-ratio-normalized input.
    single_line = tile.height <= tile.width <= 100 * tile.height
    for row in engines.recognize(tile, single_line=single_line):
        mapped = remap(row.bbox, bounds, tile.size)
        area = overlap(box, mapped, 0) * overlap(box, mapped, 1)
        if area and row.ocr_score >= 0.65:
            candidates.append((area, row.ocr_score, mapped, row.text))
    if not candidates:
        return None
    area, score, mapped, text = max(candidates)
    if area < (box[2] - box[0]) * (box[3] - box[1]) * 0.35:
        return None
    return mapped, text, score


def _worker():
    # Keep protocol output on a private descriptor, even if native DLLs print.
    stream = sys.stdin.buffer
    with (
        os.fdopen(os.dup(sys.stdout.fileno()), "wb") as replies,
        open(os.devnull, "w") as sink,
    ):
        os.dup2(sink.fileno(), sys.stdout.fileno())
        while header := stream.readline():
            size, box = json.loads(header)
            raw = stream.read(size)
            if len(raw) != size:
                break
            try:
                result = scan(raw, box)
                data = [asdict(line) for line in result] if box is None else result
                payload = json.dumps([None, data])
                del result, data
            except Error as exc:
                payload = json.dumps([exc.data["code"], exc.data["message"]])
            except Exception:  # noqa: BLE001 - never leak a path or OCR text across this boundary
                payload = json.dumps(["OCR_FAILED", "Could not recognize the image."])
            del raw
            replies.write(payload.encode("ascii") + b"\n")
            replies.flush()
            del payload


class CPU:
    """One isolated worker. No inherited MCP input handle or shared SQLite state."""

    def __init__(self, timeout=30):
        self.timeout = timeout
        self.process = None
        self.pool = ThreadPoolExecutor(max_workers=1)

    def _stop(self):
        child = self.process
        if child is not None:
            if child.poll() is None:
                child.kill()
            child.wait()
            child.stdin.close()
            child.stdout.close()
            self.process = None

    def close(self):
        self._stop()
        self.pool.shutdown()

    @staticmethod
    def _exchange(child, raw, box):
        child.stdin.write(json.dumps([len(raw), box]).encode("ascii") + b"\n")
        child.stdin.write(raw)
        child.stdin.flush()
        return json.loads(child.stdout.readline())

    def __call__(self, raw, box=None):
        if self.process is None:
            self.process = subprocess.Popen(
                [sys.executable, "-I", "-m", "pixen.ocr"],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        pending = self.pool.submit(self._exchange, self.process, raw, box)
        try:
            code, result = pending.result(timeout=self.timeout)
        except TimeoutError as exc:
            self._stop()
            raise Error(
                "TIMEOUT", "OCR took too long. Retry with a smaller image."
            ) from exc
        except (OSError, ValueError) as exc:
            self._stop()
            raise Error("OCR_FAILED", "CPU worker stopped. Retry extraction.") from exc
        if code:
            raise Error(code, result)
        if box is not None:
            return result
        return [Line(**{**line, "bbox": tuple(line["bbox"])}) for line in result]


if __name__ == "__main__":
    _worker()
