import json
from pathlib import Path

import pytest

from copilot import address

# registry-ws/src/copilot/address.spec.ts reads the same list.
CASES = json.loads(Path(__file__).with_name("addresses.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize(("typed", "base"), CASES["good"].items())
def test_addresses_that_may_be_used(typed, base):
    host, path = address.parse(typed)
    assert f"https://{host}{path}" == base
    assert address.parse(base) == (host, path)


@pytest.mark.parametrize("typed", CASES["bad"])
def test_addresses_that_may_not_be_used(typed):
    assert address.parse(typed) is None


def test_the_length_is_limited():
    base = "https://api.example.org/"
    assert address.parse(base + "a" * (200 - len(base)))
    assert address.parse(base + "a" * (201 - len(base))) is None
