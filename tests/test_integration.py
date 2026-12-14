from pathlib import Path

import pytest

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
