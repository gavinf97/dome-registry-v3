import asyncio
import json
from dataclasses import replace

import httpx
import pytest

from copilot.errors import RunError
from copilot.providers import (
    DEFAULT_PROVIDERS,
    OWN_KEY_PROVIDERS,
    Call,
    Caller,
    LostCall,
    new_http_client,
)

from .fake_provider import anthropic_reply, openai_reply

CALL = Call("system words", "paper words", "task words json", {"type": "object"}, 9000)
KEY = "sk-" + "canary-" * 3


async def _nap(_: float) -> None:
    return None


def ask(provider, url, *, own_key=True, thinking=False, model="m-1"):
    async def go():
        async with new_http_client() as http:
            caller = Caller(
                http,
                replace(provider, base_url=url),
                KEY,
                model,
                own_key=own_key,
                thinking=thinking,
                sleep=_nap,
            )
            return await caller.ask(CALL)

    return asyncio.run(go())


ALL = {**OWN_KEY_PROVIDERS, **DEFAULT_PROVIDERS}


def test_addresses_are_https_constants():
    for provider in ALL.values():
        assert provider.base_url.startswith("https://")


@pytest.mark.parametrize("name", [n for n in ALL if n != "anthropic"])
def test_openai_shape(fake, name):
    fake.script = lambda *_: (200, {}, openai_reply('{"a": 1}', prompt=1000, cached=900))
    result = ask(ALL[name], fake.url)
    assert (result.text, result.input_miss, result.input_hit) == ('{"a": 1}', 100, 900)
    request = fake.requests[0]
    body = request["body"]
    assert request["path"] == "/chat/completions"
    assert request["headers"]["Authorization"] == f"Bearer {KEY}"
    assert body["messages"][0] == {"role": "system", "content": "system words"}
    assert body["messages"][1]["content"].startswith("paper words")
    assert KEY not in json.dumps(body)
    limit = "max_completion_tokens" if name == "openai" else "max_tokens"
    assert body[limit] == 9000
    expected = "json_object" if name in ("deepseek", "mistral") else "json_schema"
    assert body["response_format"]["type"] == expected
    if name == "deepseek":
        assert body["thinking"] == {"type": "disabled"}
    else:
        assert "thinking" not in body
    assert ("temperature" in body) == (name in ("deepseek", "mistral"))


def test_thinking_can_be_turned_on(fake):
    ask(DEFAULT_PROVIDERS["deepseek"], fake.url, thinking=True)
    body = fake.requests[0]["body"]
    assert body["thinking"] == {"type": "enabled"}
    assert "temperature" not in body


def test_anthropic_shape(fake):
    fake.script = lambda *_: (200, {}, anthropic_reply('{"a": 1}'))
    result = ask(ALL["anthropic"], fake.url)
    assert (result.text, result.input_miss, result.output) == ('{"a": 1}', 3000, 200)
    request = fake.requests[0]
    body = request["body"]
    assert request["path"] == "/messages"
    assert request["headers"]["x-api-key"] == KEY
    assert "anthropic-version" in {k.lower() for k in request["headers"]}
    assert body["system"] == "system words"
    assert body["messages"][0]["content"][0]["cache_control"] == {"type": "ephemeral"}
    assert body["output_config"]["format"]["type"] == "json_schema"
    assert not {"temperature", "thinking", "top_p"} & set(body)


def test_a_refusal_and_a_cut_answer_are_seen(fake):
    fake.script = lambda *_: (200, {}, anthropic_reply("", "refusal"))
    assert ask(ALL["anthropic"], fake.url).declined
    fake.script = lambda *_: (200, {}, openai_reply("{", "length"))
    assert ask(ALL["openai"], fake.url).cut_short


@pytest.mark.parametrize(
    ("status", "body", "code"),
    [
        (401, b"CANARY", "key_refused"),
        (403, b"CANARY", "key_refused"),
        (400, b'{"error": "API key not valid CANARY"}', "key_refused"),
        (402, b"CANARY", "quota"),
        (429, b"CANARY", "quota"),
        (413, b"CANARY", "too_long"),
        (400, b'{"error": {"code": "context_length_exceeded"}}', "too_long"),
        (400, b"CANARY", "internal"),
        (422, b"CANARY", "internal"),
        (404, b"CANARY", "internal"),
        (500, b"CANARY", "provider_down"),
        (503, b"CANARY", "provider_down"),
        (301, b"CANARY", "provider_down"),
        (307, b"CANARY", "provider_down"),
    ],
)
def test_statuses_map_to_codes_without_the_body(fake, status, body, code):
    fake.script = lambda *_: (status, {"location": "http://127.0.0.1:1/elsewhere"}, body)
    with pytest.raises(RunError) as caught:
        ask(ALL["openai"], fake.url)
    assert caught.value.code == code
    assert "CANARY" not in caught.value.message + str(caught.value) + repr(caught.value)
    assert KEY not in caught.value.message
    assert len(fake.requests) == (3 if status in (429, 500, 503) else 1)


def test_our_own_key_fault_is_not_shown_as_the_readers(fake):
    fake.script = lambda *_: (401, {}, b"")
    with pytest.raises(RunError) as caught:
        ask(DEFAULT_PROVIDERS["deepseek"], fake.url, own_key=False)
    assert caught.value.code == "provider_down"


def test_a_redirect_is_never_followed(fake):
    fake.script = lambda *_: (307, {"location": f"{fake.url}/stolen"}, b"")
    with pytest.raises(RunError):
        ask(ALL["openai"], fake.url)
    assert [r["path"] for r in fake.requests] == ["/chat/completions"]


def test_a_busy_provider_is_tried_again(fake):
    fake.script = lambda _, n: (503, {"retry-after": "1"}, b"") if n < 3 else None
    assert ask(ALL["openai"], fake.url).text
    assert len(fake.requests) == 3


@pytest.mark.parametrize("body", [b"", b"not json", b"x" * 3_000_000])
def test_a_bad_body_is_lost_and_not_paid_for_twice(fake, body):
    fake.script = lambda *_: (200, {}, body)
    with pytest.raises(LostCall) as caught:
        ask(ALL["openai"], fake.url)
    assert caught.value.error.code == "provider_down"
    assert len(fake.requests) == 1


@pytest.mark.parametrize(
    "data", [[], {}, {"choices": []}, {"choices": [1]}, {"choices": [{"message": 3}], "usage": 1}]
)
def test_odd_shapes_give_blank_text(fake, data):
    fake.script = lambda *_: (200, {}, json.dumps(data).encode())
    result = ask(ALL["openai"], fake.url)
    assert (result.text, result.input_miss, result.output) == ("", 0, 0)


def test_no_connection():
    with pytest.raises(RunError) as caught:
        ask(ALL["openai"], "http://127.0.0.1:9")
    assert caught.value.code == "provider_down"


def test_a_slow_provider_is_lost(fake, monkeypatch):
    monkeypatch.setattr("copilot.providers.CALL_SECONDS", 0.3)
    fake.delay = 2
    with pytest.raises(LostCall):
        ask(ALL["openai"], fake.url)
    assert len(fake.requests) == 1


def test_an_unsafe_model_is_refused():
    with pytest.raises(RunError):
        ask(ALL["openai"], "http://127.0.0.1:9", model="a/../b")


def test_the_client_uses_the_proxy_and_no_redirects(monkeypatch):
    monkeypatch.setenv("HTTPS_PROXY", "http://127.0.0.1:9")
    client = new_http_client()
    assert client.follow_redirects is False
    assert client.trust_env is True

    async def go():
        async with client:
            await client.get("https://api.example.org/")

    with pytest.raises(httpx.ConnectError):
        asyncio.run(go())
