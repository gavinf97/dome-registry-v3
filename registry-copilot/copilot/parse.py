"""Reads model output. Keeps only the paths that were asked for and never fills a gap."""

import json
import re
from dataclasses import dataclass
from typing import Any

from .fields import NULL_TEXT, SECTIONS
from .textutil import clean

MAX_VALUE = 5000
MAX_QUOTE = 1000
MAX_REASON = 300
_FENCE = re.compile(r"^\s*```[a-z]*\s*|\s*```\s*$", re.IGNORECASE)


class BadOutput(Exception):
    """Blank or not the JSON that was asked for."""


@dataclass(frozen=True)
class Answer:
    path: str
    value: str
    quote: str | None
    page: int | None
    document: int


def load_object(text: str) -> dict[str, Any]:
    text = _FENCE.sub("", text).strip()
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end < start:
        raise BadOutput
    try:
        data = json.loads(text[start : end + 1])
    except (ValueError, RecursionError):
        raise BadOutput from None
    if not isinstance(data, dict):
        raise BadOutput
    return data


def _plain(value: Any) -> str:
    if isinstance(value, list) and all(isinstance(v, str) for v in value):
        value = "\n".join(value)
    if isinstance(value, bool):
        value = "Yes" if value else "No"
    if isinstance(value, int | float):
        value = str(value)
    return clean(value).strip()[:MAX_VALUE].strip() if isinstance(value, str) else ""


def _number(value: Any) -> int | None:
    if isinstance(value, str) and value.strip().isdecimal():
        value = int(value.strip()[:6])
    if isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= 100_000:
        return value
    return None


def location(item: dict[str, Any]) -> tuple[str | None, int | None, int]:
    """The quote, page and document that came with a value."""
    quote = item.get("quote")
    quote = clean(quote).strip() if isinstance(quote, str) else ""
    return (
        quote if quote and len(quote) <= MAX_QUOTE else None,
        _number(item.get("page")) or None,
        _number(item.get("document")) or 0,
    )


def gate(text: str) -> tuple[bool, str]:
    data = load_object(text)
    answer = data.get("isMachineLearning")
    if isinstance(answer, str) and answer.strip().lower() in ("true", "false"):
        answer = answer.strip().lower() == "true"
    if not isinstance(answer, bool):
        raise BadOutput
    reason = " ".join(_plain(data.get("reason")).split())[:MAX_REASON]
    return answer, reason


def section(text: str, name: str) -> list[Answer]:
    """One answer for each field of the section. A missing field gets the standard null text."""
    data = load_object(text)
    inner = data.get("answers")
    source = inner if isinstance(inner, dict) else data
    paths = [f"{name}/{f}" for f in SECTIONS[name]]
    if not any(isinstance(source.get(p), dict | str) for p in paths):
        raise BadOutput
    answers = []
    for path in paths:
        item = source.get(path)
        if isinstance(item, str):
            item = {"value": item}
        item = item if isinstance(item, dict) else {}
        value = _plain(item.get("value"))
        if not value or value.rstrip(".").lower() == NULL_TEXT.lower():
            answers.append(Answer(path, NULL_TEXT, None, None, 0))
            continue
        answers.append(Answer(path, value, *location(item)))
    return answers
