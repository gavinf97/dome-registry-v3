"""Cleaning text, removing email addresses and finding quotes."""

import re
import unicodedata

EMAIL_MARK = "[email removed]"
_DOT = r"(?:\s?\.\s?|\s?[\[({]\s?dot\s?[\])}]\s?)"
_AT = r"(?:\s?@\s?|\s?[\[({]\s?at\s?[\])}]\s?)"
_EMAIL = re.compile(
    # {a.name, b.name}@example.org, then name@example.org, then name [at] example [dot] org.
    r"\{[^{}@\n]{1,200}\}\s?@\s?[\w.-]{1,200}"
    r"|[\w.+%'-]{1,64}" + _AT + r"(?:[\w-]{1,63}" + _DOT + r"){1,6}[A-Za-z]{2,24}",
    re.IGNORECASE,
)
_LEFTOVER = re.compile(r"[^\s@<>()\[\]{},;]{1,64}@[^\s@<>()\[\]{},;]{1,200}")
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ud800-\udfff]")

_QUOTE_MARKS = dict.fromkeys(map(ord, "\u2018\u2019\u201a\u201b\u2032\u00b4`"), "'")
_QUOTE_MARKS |= dict.fromkeys(map(ord, "\u201c\u201d\u201e\u201f\u2033\u00ab\u00bb"), '"')
_DASHES = dict.fromkeys([0x2010, 0x2011, 0x2012, 0x2013, 0x2014, 0x2015, 0x2212, 0xFE63, 0xFF0D])
_DASHES = dict.fromkeys(_DASHES, "-")
# A hyphen between two letters may be a line break in the PDF, so it is ignored there. A minus
# sign before a number is kept.
_WORD_HYPHEN = re.compile(r"(?<=[^\W\d_])-\s*(?=[^\W\d_])")
MIN_QUOTE = 12


def clean(text: str) -> str:
    """Tidies PDF text. PDFium marks a hyphen at a line end with U+FFFE or U+0002."""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = text.replace("\ufffe", "-").replace("\x02", "-").replace("\ufeff", "")
    return _CONTROL.sub("", text)


def strip_emails(text: str) -> str:
    return _LEFTOVER.sub(EMAIL_MARK, _EMAIL.sub(EMAIL_MARK, text))


def fold(text: str) -> str:
    """Text reduced to what must match: ligatures, quote marks, hyphens and spaces are folded."""
    text = unicodedata.normalize("NFKC", text.replace("\u00ad", ""))
    text = text.translate(_QUOTE_MARKS).translate(_DASHES)
    text = _WORD_HYPHEN.sub("", text)
    return "".join(text.split())


class QuoteFinder:
    """Finds quotes in the text that was sent to the model."""

    def __init__(self, documents: list[list[str]]) -> None:
        self._folded = [[fold(page) for page in pages] for pages in documents]

    def find(self, quote: str, document: int, page: int | None) -> tuple[int, int] | None:
        """(document, page) where the quote is, or None. Pages start at 1."""
        wanted = fold(quote)
        if len(wanted) < MIN_QUOTE:
            return None
        order = sorted(range(len(self._folded)), key=lambda d: d != document)
        for d in order:
            pages = self._folded[d]
            hint = page - 1 if page and d == document and 0 < page <= len(pages) else None
            if hint is not None and wanted in pages[hint]:
                return d, hint + 1
            for i, text in enumerate(pages):
                if wanted in text:
                    return d, i + 1
            # A sentence may run from one page to the next.
            for i in range(len(pages) - 1):
                at = (pages[i] + pages[i + 1]).find(wanted)
                if 0 <= at < len(pages[i]):
                    return d, i + 1
        return None
