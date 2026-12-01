"""A name server for test.sh. Names under probe.example point where the test wants them to."""

import os
import socket
import struct
import sys

PUBLIC, DATABASE, REFUSED = os.environ["ALLOWED_ADDRESS"], "192.168.238.202", "1.1.1.1"
A, AAAA = 1, 28
# Addresses for each question. A list of lists gives another answer each time, with the last kept.
NAMES: dict[str, dict[int, list]] = {
    "public": {A: [PUBLIC]},
    "both": {A: [PUBLIC, DATABASE]},
    "both6": {A: [PUBLIC], AAAA: ["fd12:3456::1"]},
    "database": {A: [DATABASE]},
    "host": {A: ["192.168.238.193"]},
    "ten": {A: ["10.0.0.1"]},  # BLOCKED_RANGE
    "bridge": {A: ["172.17.0.1"]},  # BLOCKED_RANGE
    "home": {A: ["192.168.1.1"]},  # BLOCKED_RANGE
    "loop": {A: ["127.0.0.1"]},
    "zero": {A: ["0.0.0.0"]},  # noqa: S104
    "metadata": {A: ["169.254.169.254"]},
    "cgnat": {A: ["100.64.0.1"]},
    "lab": {A: [REFUSED]},
    "loop6": {AAAA: ["::1"]},
    "local6": {AAAA: ["fd12:3456::1"]},
    "link6": {AAAA: ["fe80::1"]},
    "mapped6": {AAAA: ["::ffff:10.0.0.1"]},  # BLOCKED_RANGE
    "nat6": {AAAA: ["64:ff9b::a00:1"]},
    "empty": {},
    # The names that change. The check and the connection must see the same answer.
    "turns": {A: [[PUBLIC], [DATABASE]]},
    "late": {A: [[], [DATABASE]]},
}
asked: dict[tuple[str, int], int] = {}


def addresses(name: str, kind: int) -> list[str] | None:
    if name == "pypi.org":
        return [PUBLIC] if kind == A else []
    label, _, zone = name.partition(".")
    if zone != "probe.example" or label not in NAMES:
        return None
    given = NAMES[label].get(kind, [])
    if given and isinstance(given[0], list):
        turn = asked.get((name, kind), 0)
        asked[name, kind] = turn + 1
        given = given[min(turn, len(given) - 1)]
    return given


def answer(query: bytes) -> bytes:
    labels, at = [], 12
    while query[at]:
        labels.append(query[at + 1 : at + 1 + query[at]].decode("ascii", "replace"))
        at += 1 + query[at]
    (kind,) = struct.unpack("!H", query[at + 1 : at + 3])
    found = addresses(".".join(labels).lower(), kind)
    out = b""
    for address in found or []:
        raw = socket.inet_pton(socket.AF_INET if kind == A else socket.AF_INET6, address)
        out += struct.pack("!HHHIH", 0xC00C, kind, 1, 0, len(raw)) + raw  # It lives 0 seconds.
    flags = 0x8180 if found is not None else 0x8183
    head = query[:2] + struct.pack("!HHHHH", flags, 1, len(found or []), 0, 0)
    print(".".join(labels), kind, found, file=sys.stderr, flush=True)
    return head + query[12 : at + 5] + out


server = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
server.bind(("0.0.0.0", 53))  # noqa: S104
while True:
    data, caller = server.recvfrom(2048)
    server.sendto(answer(data), caller)
