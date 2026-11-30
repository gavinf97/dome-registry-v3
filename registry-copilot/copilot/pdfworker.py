"""Reads one PDF and prints JSON. Runs in its own process, so a bad file cannot harm the service.

Usage: python -I -B pdfworker.py FILE MAX_PAGES MAX_CHARACTERS
It imports nothing from this package and gets no settings, keys or proxy address.
"""

import json
import resource
import sys

MEMORY = 512 * 1024 * 1024
CPU_SECONDS = 45


def limit() -> None:
    for kind, value in (
        (resource.RLIMIT_AS, MEMORY),
        (resource.RLIMIT_CPU, CPU_SECONDS),
        (resource.RLIMIT_FSIZE, 0),
        (resource.RLIMIT_CORE, 0),
        (resource.RLIMIT_NOFILE, 32),
    ):
        resource.setrlimit(kind, (value, value))


def read(path: str, max_pages: int, max_characters: int) -> dict:
    import pypdfium2 as pdfium
    import pypdfium2.raw as raw

    resource.setrlimit(resource.RLIMIT_NPROC, (0, 0))
    with open(path, "rb") as handle:
        data = handle.read()
    if b"%PDF-" not in data[:1024]:
        return {"error": "not_pdf"}
    try:
        document = pdfium.PdfDocument(data)
        pages = len(document)
    except pdfium.PdfiumError:
        code = raw.FPDF_GetLastError()
        encrypted = code in (raw.FPDF_ERR_PASSWORD, raw.FPDF_ERR_SECURITY)
        return {"error": "encrypted" if encrypted else "malformed"}
    if pages == 0:
        return {"error": "malformed"}
    if pages > max_pages:
        return {"error": "too_long"}
    texts: list[str] = []
    total = 0
    for index in range(pages):
        page = document[index]
        text = page.get_textpage()
        # Ask for the length first, so one page cannot fill the memory.
        total += max(0, text.count_chars())
        if total > max_characters:
            return {"error": "too_long"}
        texts.append(text.get_text_bounded() or "")
        text.close()
        page.close()
    return {"pages": texts}


def main() -> None:
    limit()
    try:
        result = read(sys.argv[1], int(sys.argv[2]), int(sys.argv[3]))
    except MemoryError:
        result = {"error": "too_long"}
    except Exception:
        result = {"error": "malformed"}
    sys.stdout.write(json.dumps(result))


if __name__ == "__main__":
    main()
