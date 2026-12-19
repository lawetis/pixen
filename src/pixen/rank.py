"""Question relevance: literal tokens, identifier splitting, multilingual concepts and geometry."""

import re

from .regions import Line

CONCEPTS = {
    "error": (
        r"\b(?:errors?|failed|failure|fatal|exception|blocking)\b|报错|错误|失败|异常|阻塞|エラー",
        r"\b(?:error|fatal|exception|failed|failure|(?-i:E[A-Z]{3,}\d*)|[A-Z_]+Error)\b|错误|失败|异常",
    ),
    "port": (
        r"\bports?\b|端口|ポート",
        r"\bports?\b|端口|(?:localhost|(?:\d{1,3}\.){3}\d{1,3}|\[::1?\]|0\.0\.0\.0|https?://[^\s:]+):\s*[0-9]{2,5}\b|(?<![.\w]):\s*[0-9]{2,5}\b(?!:\d)",
    ),
    "save": (r"\bsave\b|保存", r"\bsave\b|保存"),
    "disabled": (
        r"\b(?:disabled|inactive|grayed\s+out|greyed\s+out)\b|禁用|不可用|灰色|無効",
        r"\b(?:disabled|inactive)\b|禁用|不可用|無効",
    ),
    "enabled": (r"\benabled\b|启用|有効", r"\benabled\b|启用|有効"),
    "network": (r"\bnetwork\b|网络|ネットワーク", r"\bnetwork\b|网络|ネットワーク"),
    "notification": (
        r"\bnotifications?\b|通知",
        r"\bnotifications?\b|通知",
    ),
    "warning": (r"\bwarnings?\b|警告", r"\bwarnings?\b|警告"),
    "command": (
        r"\b(?:commands?|cmd)\b|命令|コマンド",
        r"(?:^|\s)[$>❯#]\s+\S|\b(?:npm|pnpm|yarn|uv|pip|python|node|cargo|git|docker|kubectl|curl|pytest|go|make|bash|powershell)\s+\S",
    ),
    "exit_code": (
        r"\b(?:exit|status)\s*codes?\b|退出码|状态码|終了コード",
        r"\b(?:exit(?:ed)?(?:\s+with)?\s+code|status(?:\s+code)?|HTTP/\d(?:\.\d)?)\s*:?\s*\d{1,3}\b",
    ),
    "stack_location": (
        r"\b(?:stack\s*trace|traceback|which\s+file|source\s+file|line\s+number)\b|哪个文件|哪一行|第几行|堆栈|调用栈|ファイル|行番号",
        r"\bat\s+\S+\s*\([^)]+:\d+|File\s+\"[^\"]+\",\s*line\s+\d+|[\w./-]+\.(?:py|ts|tsx|js|jsx|rs|go|java|cpp|c|h|cs|rb|php|json|yaml|yml|toml):\d+",
    ),
}
STRICT_CONCEPTS = {"disabled", "enabled", "save", "network", "notification"}
STOP = set(
    "a an and are as at be button by can code did do does for from has how in is it me of on or please run section show tell that the this to under value was what where which why with full complete number line find thrown threw executed".split()  # noqa: SIM905
)
# Common cross-lingual developer terms that expand query matching without
# inventing text or loosening missing-evidence checks.
SYNONYMS = {
    "超时": ("timeout",),
    "超时时间": ("timeout",),
    "日志": ("log", "logging"),
    "级别": ("level",),
    "日志级别": ("log", "level"),
    "缓存": ("cache",),
    "大小": ("size",),
    "缓存大小": ("cache", "size"),
    "重试": ("retry",),
    "次数": ("limit", "count"),
    "延迟": ("delay",),
    "服务": ("service",),
    "代理": ("proxy",),
    "主机": ("host",),
    "代理主机": ("proxy", "host"),
    "地址": ("address", "host", "url"),
    "版本": ("version",),
    "路径": ("path",),
    "文件": ("file",),
    "账户": ("account",),
    "账号": ("account",),
    "所有者": ("owner",),
    "诊断": ("diagnostics",),
    "设置": ("settings",),
    "状态": ("status",),
    "区域": ("region",),
    "分支": ("branch",),
    "数据库": ("database", "db"),
    "重置": ("reset",),
    "取消": ("cancel",),
    "删除": ("delete",),
    "タイムアウト": ("timeout",),
    "ログ": ("log", "logging"),
    "キャッシュ": ("cache",),
    "リトライ": ("retry",),
    "プロキシ": ("proxy",),
    "ホスト": ("host",),
    "設定": ("settings",),
    "ステータス": ("status",),
}
WORDS = re.compile(r"[a-zA-Z0-9_]+")
CAMEL = re.compile(r"(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])")
CHINESE = re.compile(r"[\u3400-\u9fff]+")
JAPANESE_KANA = re.compile(r"[\u30a0-\u30ff]{2,}")
FILLER = re.compile(
    "多少|哪里|哪个|什么|如何|中的|请问|按钮|哪一|位置|显示|完整|内容|编号|是多少|是什么|时间|里面|下面|执行|运行|使用|[的和是在哪与吗下里呢吧]|设置页"
)
SECTION_HINT = re.compile(
    r"\b(?:under|in|inside|within)\s+[a-z0-9_-]+|[\u3400-\u9fff]{2,}(?:中的|下的|里的|内的|里的)|(?:の|内の).*(?:保存|ボタン|設定)",
    re.IGNORECASE,
)


def identifier_tokens(text: str) -> tuple[set[str], set[str]]:
    """Return (exact_lower_tokens, sub_tokens) splitting camelCase and snake_case."""
    exact: set[str] = set()
    parts: set[str] = set()
    for raw in WORDS.findall(text):
        low = raw.casefold()
        exact.add(low)
        for seg in raw.split("_"):
            if not seg:
                continue
            for piece in CAMEL.split(seg):
                p = piece.casefold()
                if len(p) >= 2 and p != low:
                    parts.add(p)
    return exact, parts


def _looks_like_value(text: str, *, allow_word: bool) -> bool:
    stripped = text.strip()
    if not stripped or len(stripped) > 64:
        return False
    if re.fullmatch(r"[¥$€+-]?\s*\d[\d,.]*\s*(?:[%KMB万亿]|ms|s|MB|GB|MiB|GiB|KB|KiB|px)?", stripped):
        return True
    if not allow_word:
        return False
    # Single-value cell to the right of a label (e.g. Connected, eu-west-1, v2.4.1, 10.0.0.1).
    return len(stripped.split()) <= 2 and not re.search(r"[?!。？]$", stripped)


def _closest(candidates: list[tuple[int, Line]]) -> Line | None:
    if not candidates:
        return None
    candidates.sort(key=lambda v: v[0])
    if len(candidates) > 1 and candidates[0][0] == candidates[1][0]:
        return None
    return candidates[0][1]


def adjacent_value(label: Line, lines: list[Line], *, asks_value: bool = False):
    """A short label on a dashboard/table often has its value directly below or right."""
    if len(label.text) > 24 or re.search(r"[0-9=]", label.text):
        return None
    has_colon = bool(re.search(r"[:：]\s*$", label.text))
    if re.search(r"[:：]", label.text) and not has_colon:
        return None
    x, y, right, bottom = label.bbox
    h = bottom - y
    below = []
    on_right = []
    for line in lines:
        if line is label:
            continue
        a, b, c, d = line.bbox
        if 0 <= b - bottom <= 3 * h and abs(a - x) <= h and a < right and x < c:
            below.append((b - bottom, line))
        elif 0 <= a - right <= 8 * h and min(d, bottom) - max(b, y) >= h / 2:
            on_right.append((a - right, line))
    # Prefer an unambiguous numeric/metric value directly below (KPI cards) without
    # jumping over an intervening non-value line.
    below_hit = _closest(below)
    if below_hit and _looks_like_value(below_hit.text, allow_word=False):
        return below_hit
    right_hit = _closest(on_right)
    if right_hit and _looks_like_value(
        right_hit.text, allow_word=asks_value or has_colon
    ):
        return right_hit
    return None


def _select_scoped_pair(ranked, concepts, query, extra_terms):
    """Associate a repeated control/field with its nearest matching heading in the same group."""
    matched_terms = set().union(*(r[3] for r in ranked)) if ranked else set()
    has_section_hint = bool(SECTION_HINT.search(query))
    if has_section_hint and (extra_terms - matched_terms):
        # An explicit section qualifier ("under Billing", "账单设置中的...") was not found.
        return [], ["section_not_found"]

    scoped_save = "save" in concepts and (
        any(row[3] for row in ranked) or concepts - {"save"} or has_section_hint
    )
    if scoped_save:
        pairs = []
        for line, i, _, _, facets in ranked:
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
            return ([control] if control is heading else [control, heading]), []
        return [], ["section_not_found"]

    # Generalized section scoping: e.g. "Where is Reset under Network?" or
    # "What is Timeout under Database?" when the control/field appears in multiple groups.
    if not has_section_hint:
        return None
    # Collect pairs (target, heading) in the same geometric group whose combined coverage
    # strictly exceeds either line alone.
    best_single = max(len(r[3] | r[4]) for r in ranked)
    pairs = []
    for target, i, score_t, keys_t, tags_t in ranked:
        cov_t = keys_t | tags_t
        for heading, j, score_h, keys_h, tags_h in ranked:
            if heading is target or heading.group != target.group or j > i:
                continue
            cov_h = keys_h | tags_h
            combined = cov_t | cov_h
            if len(combined) > max(len(cov_t), len(cov_h)) and len(combined) > best_single:
                pairs.append((len(combined), score_t + score_h - (i - j), target, heading))
    if pairs:
        _, _, control, heading = max(pairs, key=lambda p: (p[0], p[1]))
        return [control, heading], []
    # If the user explicitly asked "X under Y" and we matched X and Y only in disjoint groups,
    # do not return a wrong section's control.
    groups_by_term: dict[str, set[int]] = {}
    for line, _, _, keys, tags in ranked:
        for term in keys | tags:
            groups_by_term.setdefault(term, set()).add(line.group)
    if len(groups_by_term) >= 2:
        group_sets = list(groups_by_term.values())
        if any(len(gs) > 1 for gs in group_sets) and not set.intersection(*group_sets):
            return [], ["section_not_found"]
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
    raw_words = [w for w in WORDS.findall(plain) if w not in STOP]
    words = set(raw_words)
    # Also expand camelCase/snake_case tokens written in the question itself.
    q_exact, q_parts = identifier_tokens(plain)
    q_exact -= STOP
    q_parts -= STOP

    chunks = [
        part for part in CHINESE.findall(FILLER.sub(" ", plain)) if len(part) >= 2
    ]
    kana_chunks = JAPANESE_KANA.findall(plain)

    # Prefer the longest visible Chinese fragments to isolated common characters,
    # and map known bilingual developer terms to visible English equivalents.
    literals = set(words)
    expanded: set[str] = set()
    corpus = "\n".join(line.text.casefold() for line in lines)
    corpus_exact: set[str] = set()
    corpus_parts: set[str] = set()
    for line in lines:
        e, p = identifier_tokens(line.text)
        corpus_exact.update(e)
        corpus_parts.update(p)
    corpus_all = corpus_exact | corpus_parts

    for chunk in chunks:
        if chunk in corpus:
            literals.add(chunk)
            continue
        matched_sub = False
        for n in range(min(8, len(chunk)), 1, -1):
            hits = {
                chunk[i : i + n]
                for i in range(len(chunk) - n + 1)
                if chunk[i : i + n] in corpus
            }
            if hits:
                literals.update(hits)
                matched_sub = True
                break
        if not matched_sub:
            # Check exact chunk and 2-char/4-char known developer synonyms.
            syn_hits = set()
            if chunk in SYNONYMS:
                syn_hits.update(t for t in SYNONYMS[chunk] if t in corpus_all)
            if not syn_hits:
                for n in range(min(4, len(chunk)), 1, -1):
                    for i in range(len(chunk) - n + 1):
                        sub = chunk[i : i + n]
                        if sub in SYNONYMS:
                            syn_hits.update(t for t in SYNONYMS[sub] if t in corpus_all)
            expanded.update(syn_hits)

    for kana in kana_chunks:
        if kana in corpus:
            literals.add(kana)
        elif kana in SYNONYMS:
            expanded.update(t for t in SYNONYMS[kana] if t in corpus_all)

    # If a camelCase/snake_case query term itself isn't in corpus verbatim,
    # allow its split parts to match corpus tokens (e.g. proxy_host -> proxy, host).
    for part in q_parts:
        if part in corpus_all and not any(
            w in corpus_exact for w in q_exact if part in w
        ):
            expanded.add(part)

    all_literals = literals | expanded

    # For value questions, prefer declarations over references to the same
    # identifier. Keep all equally relevant assignments, not just the first.
    asks_value = bool(
        re.search(r"\b(?:what|value)\b|多少|什么|取值|ですか|とは", query)
    )
    ranked = []
    found = set()
    for index, line in enumerate(lines):
        text = line.text.casefold()
        exact_toks, sub_toks = identifier_tokens(line.text)
        exact = set()
        sub_match = set()
        for w in all_literals:
            if w in exact_toks or (CHINESE.fullmatch(w) and w in text) or (
                JAPANESE_KANA.fullmatch(w) and w in text
            ):
                exact.add(w)
            elif w in sub_toks:
                sub_match.add(w)
        matched_keys = exact | sub_match
        facets = {
            k for k in concepts if re.search(CONCEPTS[k][1], line.text, re.IGNORECASE)
        }
        if not matched_keys and not facets:
            continue
        score = (
            12 * len(exact)
            + 10 * len(sub_match)
            + 6 * len(facets)
            + 3 * (query in text)
        )
        if asks_value and any(
            re.search(
                r"(?<!\w)[a-z0-9_]*"
                + re.escape(key)
                + r"[a-z0-9_]*\s*(?:=(?![=>])|:(?!:))\s*\S",
                text,
            )
            for key in matched_keys
        ):
            score += 4
        if {"error", "port"} <= facets:
            score += 10
        if "save" in facets:
            score += 2
        found.update(facets)
        ranked.append((line, index, score, matched_keys, facets))

    missing = concepts - found
    if not ranked or missing & STRICT_CONCEPTS:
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

    matched_all = set().union(*(r[3] for r in ranked))
    missing_section_words = set()
    for w in words:
        if w in matched_all:
            continue
        _, w_parts = identifier_tokens(w)
        if not (w_parts and w_parts <= matched_all):
            missing_section_words.add(w)
    unmatched_chunks = {
        chunk
        for chunk in chunks
        if chunk not in corpus
        and chunk not in SYNONYMS
        and not any(
            sub in SYNONYMS and any(s in matched_all for s in SYNONYMS[sub])
            for sub in (chunk,)
        )
    }
    scoped = _select_scoped_pair(
        ranked, concepts, query, missing_section_words | unmatched_chunks
    )
    if scoped is not None:
        return scoped

    ranked.sort(key=lambda r: -r[2])  # stable reading order for ties
    top = ranked[0]
    covered = top[3] | top[4]
    chosen = [top[0]]
    for row, _, score, keys, tags in ranked[1:]:
        if (keys | tags) - covered or score == top[2]:
            chosen.append(row)
            covered.update(keys | tags)
    if len(chosen) == 1 and top[3] and not concepts:
        neighbor = adjacent_value(chosen[0], lines, asks_value=asks_value)
        if neighbor:
            chosen.append(neighbor)
    return chosen, sorted("missing_" + k for k in missing)
