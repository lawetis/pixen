"""Question relevance: literal tokens, multilingual concepts and proximity."""

import re

from .regions import Line

CONCEPTS = {
    "error": (
        r"\b(?:errors?|failed|failure|fatal|exception|blocking)\b|报错|错误|失败|异常|阻塞|エラー",
        r"\b(?:error|fatal|exception|failed|failure|(?-i:E[A-Z]{3,}\d*)|[A-Z_]+Error)\b|错误|失败|异常",
    ),
    "port": (r"\bports?\b|端口|ポート", r"\bports?\b|端口|:\s*[0-9]{2,5}\b"),
    "save": (r"\bsave\b|保存", r"\bsave\b|保存"),
    "disabled": (
        r"\b(?:disabled|inactive)\b|禁用|不可用|灰色",
        r"\b(?:disabled|inactive)\b|禁用|不可用",
    ),
    "enabled": (r"\benabled\b|启用", r"\benabled\b|启用"),
    "network": (r"\bnetwork\b|网络", r"\bnetwork\b|网络"),
    "notification": (r"\bnotifications?\b|通知", r"\bnotifications?\b|通知"),
    "warning": (r"\bwarnings?\b|警告", r"\bwarnings?\b|警告"),
}
STOP = set(
    "a an and are as at be button by can code did do does for from has how in is it of on or show tell me that the this to under value was what where which why with full complete number line find please section".split()  # noqa: SIM905
)
WORDS = re.compile(r"[a-zA-Z0-9_]+")
CHINESE = re.compile(r"[\u3400-\u9fff]+")
FILLER = re.compile(
    "多少|哪里|哪个|什么|如何|中的|请问|按钮|哪一|位置|显示|完整|内容|编号|是多少|[的和是在哪与吗下里]|设置页"
)


def adjacent_value(label: Line, lines: list[Line]):
    """A short label on a dashboard often has its value directly below or right."""
    if len(label.text) > 24 or re.search(r"[0-9=:：]", label.text):
        return None
    x, y, right, bottom = label.bbox
    h = bottom - y
    neighbors = []
    for line in lines:
        a, b, c, d = line.bbox
        if 0 <= b - bottom <= 3 * h and abs(a - x) <= h and a < right and x < c:
            neighbors.append((b - bottom, line))
        elif 0 <= a - right <= 8 * h and min(d, bottom) - max(b, y) >= h / 2:
            neighbors.append((a - right, line))
    # Never jump over an intervening non-value, or choose between tied values.
    neighbors.sort(key=lambda v: v[0])
    if not neighbors or len(neighbors) > 1 and neighbors[0][0] == neighbors[1][0]:
        return None
    candidate = neighbors[0][1]
    if re.fullmatch(r"[¥$€+-]?\s*\d[\d,.]*\s*[%KMB万亿]?", candidate.text.strip()):
        return candidate
    return None


def select(lines: list[Line], question: str):
    if not lines:
        return [], ["no_text"]
    if not question.strip():
        return lines, []
    query = question.casefold()
    concepts = {
        k
        for k, (intent, _) in CONCEPTS.items()
        if re.search(intent, query, re.IGNORECASE)
    }
    plain = query
    for k in sorted(concepts):
        plain = re.sub(CONCEPTS[k][0], " ", plain, flags=re.IGNORECASE)
    words = set(WORDS.findall(plain)) - STOP
    chunks = [
        part for part in CHINESE.findall(FILLER.sub(" ", plain)) if len(part) >= 2
    ]
    # Prefer the longest visible Chinese fragments to isolated common characters.
    literals = set(words)
    corpus = "\n".join(line.text.casefold() for line in lines)
    for chunk in chunks:
        if chunk in corpus:
            literals.add(chunk)
            continue
        for n in range(min(8, len(chunk)), 1, -1):
            hits = {
                chunk[i : i + n]
                for i in range(len(chunk) - n + 1)
                if chunk[i : i + n] in corpus
            }
            if hits:
                literals.update(hits)
                break
    # For value questions, prefer declarations over references to the same
    # identifier. Keep all equally relevant assignments, not just the first.
    asks_value = re.search(r"\b(?:what|value)\b|多少|什么|取值", query)
    ranked = []
    found = set()
    for index, line in enumerate(lines):
        text = line.text.casefold()
        tokens = set(WORDS.findall(text))
        exact = {
            w for w in literals if w in tokens or (CHINESE.fullmatch(w) and w in text)
        }
        facets = {
            k for k in concepts if re.search(CONCEPTS[k][1], line.text, re.IGNORECASE)
        }
        if not exact and not facets:
            continue
        score = 12 * len(exact) + 6 * len(facets) + 3 * (query in text)
        if asks_value and any(
            re.search(
                r"(?<!\w)" + re.escape(key) + r"\s*(?:=(?![=>])|:(?!:))\s*\S", text
            )
            for key in exact
        ):
            score += 4
        if {"error", "port"} <= facets:
            score += 10
        if "save" in facets:
            score += 2
        found.update(facets)
        ranked.append((line, index, score, exact, facets))

    missing = concepts - found
    if not ranked or missing & {
        "disabled",
        "enabled",
        "save",
        "network",
        "notification",
    }:
        return [], ["no_matching_text"]
    # An explicit number or error identifier must not silently fall back to a different one.
    required = {
        w
        for w in words
        if any(c.isdigit() for c in w)
        or re.fullmatch(r"e(?:addr|conn|timed|acces|noent)\w*", w)
    }
    if required - set().union(*(r[3] for r in ranked)):
        return [], ["literal_not_found"]
    if "save" in concepts and (any(row[3] for row in ranked) or concepts - {"save"}):
        # Associate a control with the nearest matching title in its own block.
        pairs = []
        for line, i, _, exact, facets in ranked:
            if "save" not in facets:
                continue
            for title, j, score, keys, tags in ranked:
                if (
                    title.group == line.group
                    and j <= i
                    and (keys or tags - {"save"})
                    and (concepts - {"save"}) <= (tags | facets)
                ):
                    pairs.append((score - (i - j), line, title))
        if pairs:
            _, control, heading = max(pairs, key=lambda p: p[0])
            return [control] if control is heading else [control, heading], []
        return [], ["section_not_found"]
    ranked.sort(key=lambda r: -r[2])  # stable reading order for ties
    top = ranked[0]
    covered = top[3] | top[4]
    chosen = [top[0]]
    for row, _, score, keys, tags in ranked[1:]:
        if (keys | tags) - covered or score == top[2]:
            chosen.append(row)
            covered.update(keys | tags)
    if len(chosen) == 1 and top[3] and not concepts:
        neighbor = adjacent_value(chosen[0], lines)
        if neighbor:
            chosen.append(neighbor)
    return chosen, sorted("missing_" + k for k in missing)
