"""The address of a model API that a person typed. One pattern, so no two parsers can disagree.

registry-ws/src/copilot/address.ts holds the same rule, and its test compares the two.
"""

import re

MAX_ADDRESS = 200
SUFFIX = "/chat/completions"
# https, a name of two labels or more that ends in letters, port 443, and a plain path.
_SHAPE = re.compile(
    r"https://((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63})(?::443)?"
    r"((?:/[A-Za-z0-9._~@:+-]+)*)",
)
# Names that belong to local networks. The proxy refuses them too.
LOCAL = frozenset(
    [
        "local",
        "localhost",
        "localdomain",
        "internal",
        "intranet",
        "private",
        "lan",
        "home",
        "corp",
        "arpa",
        "onion",
        "test",
        "invalid",
        "alt",
    ]
)


def parse(text: str) -> tuple[str, str] | None:
    """The host and the path without a final slash, or None when the address must not be used."""
    if len(text) > MAX_ADDRESS or not text.isascii():
        return None
    text = text.rstrip("/")
    if text.endswith(SUFFIX):
        text = text.removesuffix(SUFFIX).rstrip("/")
    scheme, mark, rest = text.partition("://")
    host, slash, path = rest.partition("/")
    match = _SHAPE.fullmatch(f"{scheme.lower()}{mark}{host.lower()}{slash}{path}")
    if match is None or match[1].rsplit(".", 1)[1] in LOCAL:
        return None
    if any(part in (".", "..") for part in match[2].split("/")):
        return None
    return match[1], match[2]
