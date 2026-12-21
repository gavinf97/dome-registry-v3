"""Reads the multipart body in pieces and writes files to a private folder, with hard limits."""

import asyncio
import json
import re
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from python_multipart.multipart import MultipartParser, parse_options_header

from . import address, modes
from .pdf import has_magic
from .providers import DEFAULT_PROVIDERS, MODEL_ID

MAX_FILE = 20 * 1024 * 1024
MAX_TEXT = 4 * 1024 * 1024
MAX_REQUEST = 8 * 1024
MAX_HEADERS = 4 * 1024
# Any number of files. They wait in memory, so together they have a limit.
MAX_TOTAL = 200 * 1024 * 1024
MAX_BODY = MAX_TOTAL + MAX_TEXT + 1024 * 1024
UPLOAD_SECONDS = 120
TASKS = ("answers", "details")
# The modes a request may choose, by id or by the pipeline number they had before. The short
# context mode needs the embedding model of a built-in model.
MODES = (modes.SMALL, modes.LARGE)
# "default" alone is still read as DeepSeek, the one built-in model there was before.
PROVIDERS = ("own", "default", *(f"default:{name}" for name in DEFAULT_PROVIDERS))
_FIELDS = {"runId", "task", "provider", "model", "title", "maxCostUsd", "pipeline", "publication"}
_FIELDS |= {"baseUrl", "ticket", "mode"}
_TICKET = re.compile(r"[A-Za-z0-9_-]{1,1000}\.[A-Za-z0-9_-]{43}")


class BadUpload(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(status)
        self.status = status
        self.message = message


@dataclass
class Upload:
    request: dict[str, Any] = field(default_factory=dict)
    pdfs: list[Path] = field(default_factory=list)
    text: str | None = field(default=None, repr=False)


class _Reader:
    def __init__(self, folder: Path, boundary: bytes) -> None:
        self._folder = folder
        self._name = ""
        self._header = bytearray()
        self._value = bytearray()
        self._headers = 0
        self._kind = ""
        self._buffer = bytearray()
        self._size = 0
        self._handle: Any = None
        self.ended = False
        self.pdfs: list[Path] = []
        self.parts: dict[str, bytes] = {}
        self.parser = MultipartParser(
            boundary,
            {
                "on_part_begin": self._begin,
                "on_part_data": self._data,
                "on_part_end": self._end,
                "on_header_field": self._header_name,
                "on_header_value": self._header_value,
                "on_header_end": self._header_end,
                "on_headers_finished": self._ready,
                "on_end": self._finish,
            },
        )

    def _begin(self) -> None:
        self._kind = ""
        self._size = 0
        self._headers = 0
        self._buffer = bytearray()

    def _room(self, count: int) -> None:
        self._headers += count
        if self._headers > MAX_HEADERS:
            raise BadUpload(400, "The upload could not be read.")

    def _header_name(self, data: bytes, start: int, end: int) -> None:
        self._room(end - start)
        self._header += data[start:end]

    def _header_value(self, data: bytes, start: int, end: int) -> None:
        self._room(end - start)
        self._value += data[start:end]

    def _header_end(self) -> None:
        if bytes(self._header).lower() == b"content-disposition":
            _, options = parse_options_header(bytes(self._value))
            self._kind = options.get(b"name", b"").decode("latin-1")
        self._header.clear()
        self._value.clear()

    def _ready(self) -> None:
        if self._kind == "pdf":
            path = self._folder / f"{len(self.pdfs)}.pdf"
            self._handle = path.open("xb")
            self.pdfs.append(path)
        elif self._kind not in ("request", "text") or self._kind in self.parts:
            raise BadUpload(400, "The upload has a part that is not expected.")

    def _data(self, data: bytes, start: int, end: int) -> None:
        self._size += end - start
        piece = data[start:end]
        if self._kind == "pdf":
            if self._size > MAX_FILE:
                raise BadUpload(413, "A file is larger than 20 MB.")
            if len(self._buffer) < 1024:
                self._buffer += piece[: 1024 - len(self._buffer)]
                if len(self._buffer) >= 1024 and not has_magic(bytes(self._buffer)):
                    raise BadUpload(415, "A file is not a PDF.")
            self._handle.write(piece)
            return
        if self._size > (MAX_TEXT if self._kind == "text" else MAX_REQUEST):
            raise BadUpload(413, "The text is too long.")
        self._buffer += piece

    def _end(self) -> None:
        if self._kind == "pdf":
            self.close()
            if not has_magic(bytes(self._buffer)):
                raise BadUpload(415, "A file is not a PDF.")
        else:
            self.parts[self._kind] = bytes(self._buffer)

    def _finish(self) -> None:
        self.ended = True

    def close(self) -> None:
        if self._handle is not None:
            self._handle.close()
            self._handle = None


def _check_request(raw: bytes | None) -> dict[str, Any]:
    bad = BadUpload(400, "The request part is not valid.")
    try:
        data = json.loads(raw or b"")
    except (ValueError, RecursionError):
        raise bad from None
    if not isinstance(data, dict) or set(data) - _FIELDS:
        raise bad
    cost = data.get("maxCostUsd")
    title, model, own = data.get("title"), data.get("model"), data.get("provider") == "own"
    base, ticket = data.get("baseUrl"), data.get("ticket")
    named = [data.pop(key, None) for key in ("mode", "pipeline")]
    mode = named[0] if named[0] is not None else named[1]
    if (
        not isinstance(data.get("runId"), str)
        or not 1 <= len(data["runId"]) <= 64
        or data.get("task", "answers") not in TASKS
        or not isinstance(data.get("publication", False), bool)
        or (mode is not None and (not isinstance(mode, str) or modes.of(mode) not in MODES))
        or data.get("provider") not in PROVIDERS
        or (base is None) == own
        or (own and (not isinstance(base, str) or address.parse(base) is None))
        or (ticket is not None and not (own and isinstance(ticket, str)))
        or (ticket is not None and not _TICKET.fullmatch(ticket))
        or isinstance(cost, bool)
        or not isinstance(cost, int | float)
        or not 0 <= cost <= 10
        or (title is not None and (not isinstance(title, str) or len(title) > 1000))
        or (model is not None and (not isinstance(model, str) or not MODEL_ID.fullmatch(model)))
    ):
        raise bad
    if mode is not None:
        data["mode"] = modes.of(mode).id
    return data


async def receive(body: AsyncIterator[bytes], content_type: str, folder: Path) -> Upload:
    kind, options = parse_options_header(content_type)
    boundary = options.get(b"boundary", b"")
    if kind != b"multipart/form-data" or not 1 <= len(boundary) <= 200:
        raise BadUpload(415, "Send the paper as a form upload.")
    reader = _Reader(folder, boundary)
    total = 0
    try:
        async with asyncio.timeout(UPLOAD_SECONDS):
            async for chunk in body:
                total += len(chunk)
                if total > MAX_BODY:
                    raise BadUpload(413, "The upload is too large.")
                reader.parser.write(chunk)
            reader.parser.finalize()
    except TimeoutError:
        raise BadUpload(408, "The upload took too long.") from None
    except ValueError:  # The parser's own faults. The message may quote the body.
        raise BadUpload(400, "The upload could not be read.") from None
    finally:
        reader.close()
    if not reader.ended:
        raise BadUpload(400, "The upload ended early.")
    text = reader.parts.get("text")
    if bool(reader.pdfs) == (text is not None):
        raise BadUpload(400, "Send either PDF files or open full text.")
    try:
        words = text.decode("utf-8") if text is not None else None
    except UnicodeDecodeError:
        raise BadUpload(400, "The text is not valid UTF-8.") from None
    return Upload(_check_request(reader.parts.get("request")), reader.pdfs, words)
