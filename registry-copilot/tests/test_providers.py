import asyncio
import json
from dataclasses import replace

import httpx
import pytest

from copilot.errors import RunError
from copilot.providers import (
    CUSTOM,
    DEFAULT_PROVIDERS,
    KNOWN_PROVIDERS,
    MAX_STEPS,
    Call,
    Caller,
    LostCall,
    Relay,
    new_http_client,
    new_relay_client,
    provider_for,
)

from .fake_provider import anthropic_reply, openai_reply, vector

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


ALL = {p.id: p for p in KNOWN_PROVIDERS.values()}


def test_addresses_are_https_constants():
    for host, provider in KNOWN_PROVIDERS.items():
        assert provider.base_url.startswith(f"https://{host}")


@pytest.mark.parametrize("name", [n for n in ALL if n not in ("anthropic", "ai4eosc")])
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


def test_the_profile_follows_the_host():
    def base(text):
        found = provider_for(text, KNOWN_PROVIDERS)
        return found and (found.id, found.base_url)

    assert base("https://api.openai.com") == ("openai", "https://api.openai.com/v1")
    assert base("https://API.openai.com/evil/path") == ("openai", "https://api.openai.com/v1")
    assert base("https://api.anthropic.com/v1") == ("anthropic", "https://api.anthropic.com/v1")
    assert base("https://vllm.cloud.ai4eosc.eu/v1") == (
        "ai4eosc",
        "https://vllm.cloud.ai4eosc.eu/v1",
    )
    for other in ("https://api.openai.com.example.org/v1", "https://x.api.openai.com", "nonsense"):
        assert base(other) is None


def through_relay(fake, calls=1):
    """The answer and the caller, with the fake in the place of model-relay."""

    async def go():
        async with new_http_client() as http, new_relay_client() as local:
            relay = Relay(local, fake.url, "the-ticket")
            caller = Caller(http, CUSTOM, KEY, "org/m-1", own_key=True, relay=relay, sleep=_nap)
            return [await caller.ask(CALL) for _ in range(calls)][-1]

    return asyncio.run(go())


def answered(status, data):
    return 200, {"X-Relay": "answer", "X-Relay-Status": str(status)}, data


def test_the_relay_gets_the_ticket_and_the_key(fake):
    fake.script = lambda *_: answered(200, openai_reply('{"a": 1}'))
    assert through_relay(fake).text == '{"a": 1}'
    request = fake.requests[0]
    assert request["path"] == "/call"
    assert request["headers"]["X-Relay-Ticket"] == "the-ticket"
    assert request["headers"]["X-Model-Key"] == KEY
    assert "Authorization" not in request["headers"]
    body = request["body"]
    assert body["response_format"]["type"] == "json_schema"
    assert body["max_tokens"] == 9000
    assert not {"temperature", "thinking"} & set(body)
    assert KEY not in json.dumps(body)


@pytest.mark.parametrize(
    ("words", "refuses", "ends"),
    [
        # Each one refuses a request until it is asked in the way it can answer.
        (b"unknown response_format json_schema", lambda b: mode(b) == "json_schema", "json_object"),
        (b"response_format is not supported", lambda b: mode(b) != "none", "none"),
        (b"no", lambda b: mode(b) != "none" or "max_tokens" in b, "none"),
        (
            b"use max_completion_tokens instead of max_tokens",
            lambda b: "max_tokens" in b,
            "json_schema",
        ),
        (b"max_tokens is too large", lambda b: sized(b) > 5000, "json_schema"),
        (b"max_tokens is not known here", lambda b: sized(b) > 0, "json_schema"),
    ],
)
def test_a_weak_provider_is_asked_for_less(fake, words, refuses, ends):
    def script(entry, _):
        if refuses(entry["body"]):
            return answered(400, words)
        return answered(200, openai_reply("{}"))

    fake.script = script
    assert through_relay(fake, calls=3).text == "{}"
    # The two later questions are asked in the way that worked.
    assert len(fake.requests) <= 1 + MAX_STEPS + 2
    last = fake.requests[-3:]
    assert [r["body"] for r in last] == [last[0]["body"]] * 3
    assert mode(last[0]["body"]) == ends
    task = last[0]["body"]["messages"][1]["content"]
    assert ('JSON schema:\n{"type":"object"}' in task) == (ends != "json_schema")


def mode(body):
    return body.get("response_format", {}).get("type", "none")


def sized(body):
    return max(body.get("max_tokens", 0), body.get("max_completion_tokens", 0))


@pytest.mark.parametrize("status", [400, 422])
def test_a_provider_that_refuses_everything_is_left_after_a_few_steps(fake, status):
    fake.script = lambda *_: answered(status, b"CANARY")
    with pytest.raises(RunError) as caught:
        through_relay(fake)
    assert caught.value.code == "internal"
    assert len(fake.requests) <= 1 + MAX_STEPS


@pytest.mark.parametrize(
    ("status", "data", "code"),
    [
        (400, b"API key not valid", "key_refused"),
        (401, b"", "key_refused"),
        (400, b"maximum context length is 8192 tokens", "too_long"),
        (404, b"", "internal"),
        (302, b"", "provider_down"),
    ],
)
def test_other_faults_are_not_asked_again(fake, status, data, code):
    fake.script = lambda *_: answered(status, data)
    with pytest.raises(RunError) as caught:
        through_relay(fake)
    assert caught.value.code == code
    assert len(fake.requests) == 1


def test_named_providers_do_not_step(fake):
    fake.script = lambda *_: (400, {}, b"unknown response_format")
    with pytest.raises(RunError):
        ask(ALL["openai"], fake.url)
    assert len(fake.requests) == 1


def test_calls_at_the_same_time_step_once(fake):
    def script(entry, _):
        if mode(entry["body"]) == "json_schema":
            return answered(400, b"response_format")
        return answered(200, openai_reply("{}"))

    fake.script = script
    fake.delay = 0.2

    async def go():
        async with new_http_client() as http, new_relay_client() as local:
            relay = Relay(local, fake.url, "t")
            caller = Caller(http, CUSTOM, KEY, "m", own_key=True, relay=relay, sleep=_nap)
            return await asyncio.gather(*(caller.ask(CALL) for _ in range(2)))

    asyncio.run(go())
    assert [mode(r["body"]) for r in fake.requests[2:]] == ["json_object"] * 2


@pytest.mark.parametrize(
    ("status", "word", "kind", "calls"),
    [
        (502, "unreachable", RunError, 3),
        (503, "busy", RunError, 3),
        (502, "lost", LostCall, 1),
        (200, "", LostCall, 1),
        (500, "internal", LostCall, 1),
        (401, "ticket", RunError, 1),
        (429, "calls", RunError, 1),
        (413, "size", RunError, 1),
    ],
)
def test_what_the_relay_says_itself(fake, status, word, kind, calls):
    fake.script = lambda *_: (status, {"X-Relay": word} if word else {}, b"CANARY")
    with pytest.raises(kind) as caught:
        through_relay(fake)
    error = caught.value.error if kind is LostCall else caught.value
    assert "CANARY" not in error.message
    assert len(fake.requests) == calls
    if word in ("unreachable", "lost", "busy"):
        assert error.message.startswith("This address could not be reached")


def test_the_relay_is_reached_without_a_proxy(monkeypatch):
    for name in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"):
        monkeypatch.setenv(name, "http://127.0.0.1:9")
    client = new_relay_client()
    assert client.trust_env is False
    assert client.follow_redirects is False


@pytest.mark.parametrize("count", [10**4000, -1, True, "5", 1.5, None])
def test_odd_token_counts_do_no_harm(fake, count):
    data = {"choices": [{"message": {"content": "{}"}}]}
    data["usage"] = {"prompt_tokens": count, "completion_tokens": count}
    fake.script = lambda *_: answered(200, json.dumps(data).encode())
    result = through_relay(fake)
    assert 0 <= result.input_miss <= 10**9
    assert 0 <= result.output <= 10**9


def test_the_built_in_ai4eosc_model_has_a_fixed_address_and_settings():
    assert list(DEFAULT_PROVIDERS) == ["deepseek", "ai4eosc"]
    built_in = DEFAULT_PROVIDERS["ai4eosc"]
    assert built_in.base_url == "https://vllm.cloud.ai4eosc.eu/v1"
    assert (built_in.json_mode, built_in.body, built_in.generic) == (
        "none",
        {"temperature": 0},
        False,
    )
    # A reader's own AI4EOSC key keeps the generic profile and the path that was typed.
    assert KNOWN_PROVIDERS["vllm.cloud.ai4eosc.eu"].generic is True
    # Both stream, as its gateway ends a silent call after about 50 seconds.
    assert built_in.stream
    assert KNOWN_PROVIDERS["vllm.cloud.ai4eosc.eu"].stream
    assert not any(p.stream for p in KNOWN_PROVIDERS.values() if p.id != "ai4eosc")


def sse(*events, done=True):
    lines = [f"data: {json.dumps(e)}\n\n" for e in events]
    if done:
        lines.append("data: [DONE]\n\n")
    return 200, {"content-type": "text/event-stream"}, "".join(lines).encode()


def part(text=None, finish=None):
    return {"choices": [{"delta": {"content": text} if text else {}, "finish_reason": finish}]}


USAGE = {"choices": [], "usage": {"prompt_tokens": 7463, "completion_tokens": 638}}


def test_a_streamed_answer_is_put_together(fake):
    fake.script = lambda *_: sse(part('{"a": '), part('"b"}'), part(finish="stop"), USAGE)
    result = ask(DEFAULT_PROVIDERS["ai4eosc"], fake.url, own_key=False)
    assert result.text == '{"a": "b"}'
    assert (result.input_miss, result.output, result.cut_short) == (7463, 638, False)
    body = fake.requests[0]["body"]
    assert body["stream"] is True
    assert body["stream_options"] == {"include_usage": True}


def test_a_streamed_answer_that_ran_out_is_seen(fake):
    fake.script = lambda *_: sse(part("{"), part(finish="length"))
    assert ask(DEFAULT_PROVIDERS["ai4eosc"], fake.url, own_key=False).cut_short is True


def test_a_stream_that_is_cut_is_lost(fake):
    fake.script = lambda *_: sse(part('{"a"'), done=False)
    with pytest.raises(LostCall) as caught:
        ask(DEFAULT_PROVIDERS["ai4eosc"], fake.url, own_key=False)
    assert caught.value.error.code == "provider_down"
    assert len(fake.requests) == 1  # It may have been paid for, so it is not asked again.


def test_a_service_that_ignores_stream_is_read_as_usual(fake):
    result = ask(DEFAULT_PROVIDERS["ai4eosc"], fake.url, own_key=False)
    assert result.text
    assert fake.requests[0]["body"]["stream"] is True


def test_other_companies_are_not_streamed(fake):
    ask(DEFAULT_PROVIDERS["deepseek"], fake.url, own_key=False)
    assert fake.requests[0]["body"]["stream"] is False
    assert "stream_options" not in fake.requests[0]["body"]


def embed(provider, url, texts, *, embed_model="org/embed-1", relay=None):
    async def go():
        async with new_http_client() as http:
            caller = Caller(
                http,
                replace(provider, base_url=url),
                KEY,
                "m-1",
                own_key=False,
                embed_model=embed_model,
                relay=relay,
                sleep=_nap,
            )
            return await caller.embed(texts)

    return asyncio.run(go())


def test_embeddings_come_in_batches_and_in_order(fake):
    texts = [f"text number {i}" for i in range(70)]
    found = embed(DEFAULT_PROVIDERS["ai4eosc"], fake.url, texts)
    assert [len(r["body"]["input"]) for r in fake.requests] == [10] * 7
    assert {r["path"] for r in fake.requests} == {"/embeddings"}
    assert fake.requests[0]["body"]["model"] == "org/embed-1"
    assert fake.requests[0]["headers"]["Authorization"] == f"Bearer {KEY}"
    assert found.vectors == [vector(t) for t in texts]
    assert found.tokens == 700


def test_a_long_answer_of_vectors_is_read(fake):
    def script(entry, _):
        rows = [{"index": i, "embedding": [0.123456789] * 12_000} for i in range(3)]
        return 200, {}, json.dumps({"data": rows}).encode()

    fake.script = script
    found = embed(DEFAULT_PROVIDERS["ai4eosc"], fake.url, ["a", "b", "c"])
    assert len(found.vectors) == 3
    assert found.tokens == 0


@pytest.mark.parametrize(
    "data",
    [
        {"data": [{"index": 0, "embedding": [1.0]}]},
        {"data": [{"index": 0, "embedding": [1.0]}, {"index": 0, "embedding": [1.0]}]},
        {"data": [{"index": 0, "embedding": [1.0]}, {"index": 1, "embedding": [1.0, 2.0]}]},
        {"data": [{"index": 0, "embedding": [1.0]}, {"index": 1, "embedding": ["x"]}]},
        {"data": [{"index": 0, "embedding": [1.0]}, {"index": 1, "embedding": [float("nan")]}]},
        {"data": [{"index": 0, "embedding": [1.0]}, {"index": 5, "embedding": [1.0]}]},
        {"data": [{"index": 0, "embedding": [1.0]}, {"index": True, "embedding": [1.0]}]},
        {"data": [{"index": 0, "embedding": []}, {"index": 1, "embedding": []}]},
        {"data": "nothing"},
        [1, 2],
    ],
)
def test_odd_vectors_are_lost(fake, data):
    fake.script = lambda *_: (200, {}, json.dumps(data).encode())
    with pytest.raises(LostCall):
        embed(DEFAULT_PROVIDERS["ai4eosc"], fake.url, ["a", "b"])


def test_an_embedding_fault_is_ours_and_not_the_readers(fake):
    fake.script = lambda *_: (401, {}, b"bad api key")
    with pytest.raises(RunError) as caught:
        embed(DEFAULT_PROVIDERS["ai4eosc"], fake.url, ["a"])
    assert caught.value.code == "provider_down"


@pytest.mark.parametrize("how", ["generic", "no model", "relay"])
def test_only_a_built_in_model_finds_passages(fake, how):
    provider = ALL["ai4eosc"] if how == "generic" else DEFAULT_PROVIDERS["ai4eosc"]
    model = None if how == "no model" else "org/embed-1"
    relay = Relay(new_relay_client(), fake.url, "t") if how == "relay" else None
    with pytest.raises(RunError):
        embed(provider, fake.url, ["a"], embed_model=model, relay=relay)
    assert fake.requests == []


def test_an_unsafe_embedding_model_is_refused():
    with pytest.raises(RunError):
        Caller(None, CUSTOM, KEY, "m-1", own_key=True, embed_model="a//b")
