from pixen.render import ranked
from pixen.schemas import Region


def test_column_neighbors_and_header_fallback():
    rows = [
        Region(id=f"r{i}", text=text, bbox=box, ocr_score=0.9)
        for i, (text, box) in enumerate(
            [
                ("Brand", (5, 5, 70, 20)),
                ("总访问量", (10, 100, 70, 130)),
                ("活跃用户", (200, 100, 260, 130)),
                ("7890", (10, 145, 70, 182)),
                ("1234", (200, 145, 260, 182)),
            ]
        )
    ]
    assert [r.text for r in ranked(rows, "总访问量是多少")] == ["总访问量", "7890"]
    assert ranked(rows, "品牌名称")[0].text == "Brand"


def test_numeric_value_wins_nearly_tied_distance():
    regions = [
        Region(id=f"r{i}", text=text, bbox=box, ocr_score=0.99)
        for i, (text, box) in enumerate(
            [
                ("Keyboard", (81, 240, 193, 276)),
                ("2994", (242, 243, 304, 271)),
                ("Monitor", (81, 320, 179, 352)),
            ]
        )
    ]
    assert [r.text for r in ranked(regions, "Keyboard stock?")] == ["Keyboard", "2994"]
