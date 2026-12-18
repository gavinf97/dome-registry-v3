import asyncio
import json

import httpx
import pytest

from copilot import models
from copilot import providers as catalogue
from copilot.errors import RunError

KEY = "sk-own-canary-key-987654321"
OPENAI = catalogue.KNOWN_PROVIDERS["api.openai.com"]
ANTHROPIC = catalogue.KNOWN_PROVIDERS["api.anthropic.com"]


def ask(reply, provider=OPENAI, relay=False):
    seen = []

    def handler(request):
        seen.append(request)
        return reply(request)

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            way = catalogue.Relay(http, "http://model-relay:8001", "t.icket") if relay else None
            return await models.list_models(http, None if relay else provider, KEY, way)

    return asyncio.run(go()), seen


def test_names_are_read_once_sorted_and_checked():
    data = {
        "data": [
            {"id": "gpt-b"},
            {"id": "GPT-a"},
            {"id": "gpt-b"},
            {"id": "models/gemini-4-neon"},
            {"id": "bad name"},
            {"id": 5},
            "x",
        ]
    }
    assert models.read(data) == ["gemini-4-neon", "GPT-a", "gpt-b"]
    assert models.read([{"id": "m"}]) == ["m"]
    with pytest.raises(ValueError, match="no list"):
        models.read({"models": []})


def test_a_known_company_is_asked_with_its_own_header():
    names, seen = ask(lambda _: httpx.Response(200, json={"data": [{"id": "gpt-6-luna"}]}))
    assert names == ["gpt-6-luna"]
    assert str(seen[0].url) == "https://api.openai.com/v1/models"
    assert seen[0].method == "GET"
    assert seen[0].headers["authorization"] == f"Bearer {KEY}"
    _, seen = ask(lambda _: httpx.Response(200, json={"data": []}), ANTHROPIC)
    assert seen[0].headers["x-api-key"] == KEY
    assert "authorization" not in seen[0].headers


def test_any_other_host_is_asked_through_the_relay():
    data = json.dumps({"data": [{"id": "org/model-1"}]}).encode()
    headers = {"X-Relay": "answer", "X-Relay-Status": "200"}
    names, seen = ask(lambda _: httpx.Response(200, headers=headers, content=data), relay=True)
    assert names == ["org/model-1"]
    assert str(seen[0].url) == "http://model-relay:8001/models"
    assert seen[0].headers["x-relay-ticket"] == "t.icket"
    assert seen[0].headers["x-model-key"] == KEY


@pytest.mark.parametrize(
    ("status", "code"),
    [
        (401, "key_refused"),
        (403, "key_refused"),
        (404, "internal"),
        (429, "quota"),
        (500, "provider_down"),
    ],
)
def test_refusals_become_one_sentence(status, code):
    with pytest.raises(RunError) as caught:
        ask(lambda _: httpx.Response(status, text=f"secret {KEY}"))
    assert caught.value.code == code
    assert KEY not in caught.value.message


def test_a_relay_that_cannot_reach_the_host_says_so():
    with pytest.raises(RunError) as caught:
        ask(lambda _: httpx.Response(502, headers={"X-Relay": "unreachable"}), relay=True)
    assert "could not be reached" in caught.value.message


def test_a_list_that_is_not_json_or_too_long():
    with pytest.raises(RunError):
        ask(lambda _: httpx.Response(200, text="<html>"))
    big = b"x" * (models.MAX_LIST + 10)
    with pytest.raises(RunError):
        ask(lambda _: httpx.Response(200, content=big))
