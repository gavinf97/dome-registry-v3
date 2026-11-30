"""Runs the PDF reader in a process of its own, with limits, and checks what comes back."""

import asyncio
import contextlib
import json
import os
import signal
import sys
from pathlib import Path

from .errors import RunError
from .textutil import clean

WORKER = Path(__file__).with_name("pdfworker.py")
MAX_PAGES = 300
MAX_CHARACTERS = 600_000
WALL_SECONDS = 60
MIN_CHARACTERS = 200

_MESSAGES = {
    "not_pdf": ("bad_pdf", "This file is not a PDF. Choose the PDF of the paper."),
    "encrypted": (
        "bad_pdf",
        "This PDF is protected by a password. Save a copy without one and try again.",
    ),
    "malformed": ("bad_pdf", "This PDF could not be read. It may be damaged."),
    "timeout": ("bad_pdf", "This PDF took too long to read. Try a simpler copy of the file."),
    "too_long": (
        "too_long",
        f"The files are longer than {MAX_PAGES} pages or {MAX_CHARACTERS:,} characters each. "
        "Remove parts that are not needed.",
    ),
    "no_text": (
        "no_text",
        "This PDF has no text that can be read. It may be a scan. Use a copy with selectable text.",
    ),
}


def fault(kind: str) -> RunError:
    code, message = _MESSAGES[kind]
    return RunError(code, message)


def has_magic(head: bytes) -> bool:
    return b"%PDF-" in head[:1024]


async def read_pages(path: Path) -> list[str]:
    """The text of each page. Raises RunError with a clear code."""
    process = await asyncio.create_subprocess_exec(
        sys.executable,
        "-I",
        "-B",
        str(WORKER),
        str(path),
        str(MAX_PAGES),
        str(MAX_CHARACTERS),
        stdin=asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
        env={"PATH": "/usr/bin:/bin"},
        cwd="/",
        start_new_session=True,
    )
    # JSON escapes can make one character six bytes long.
    cap = MAX_CHARACTERS * 6 + 10_000
    output = bytearray()
    try:
        async with asyncio.timeout(WALL_SECONDS):
            assert process.stdout is not None  # noqa: S101
            while chunk := await process.stdout.read(65_536):
                output += chunk
                if len(output) > cap:
                    raise fault("too_long")
            await process.wait()
    except TimeoutError:
        raise fault("timeout") from None
    finally:
        with contextlib.suppress(ProcessLookupError):
            os.killpg(process.pid, signal.SIGKILL)
        await asyncio.shield(process.wait())
    if process.returncode != 0:
        raise fault("timeout" if process.returncode == -signal.SIGXCPU else "malformed")
    try:
        result = json.loads(output)
    except ValueError:
        raise fault("malformed") from None
    kind = result.get("error")
    if kind is not None:
        raise fault(kind if kind in _MESSAGES else "malformed")
    pages = [clean(p) for p in result.get("pages", []) if isinstance(p, str)]
    if sum(len("".join(p.split())) for p in pages) < MIN_CHARACTERS:
        raise fault("no_text")
    return pages
