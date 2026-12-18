"""Model providers. Hosts that are known here are called through the proxy for named hosts.

Any other host is called by model-relay, with the ticket that registry-ws signed for the run.
"""

import asyncio
import json
import math
import random
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field, replace
from typing import Any

import httpx

from . import address
from .errors import RunError

MODEL_ID = re.compile(r"(?!.*(?://|\.\.))[A-Za-z0-9@](?:[A-Za-z0-9._:/@+-]{0,198}[A-Za-z0-9])?")
RELAY_URL = "http://model-relay:8001"
ANTHROPIC_VERSION = "2026-10-21"
MAX_RESPONSE = 2 * 1024 * 1024
# A batch of vectors is longer than any answer: 32 vectors of 4,096 numbers are about 3 MB.
MAX_VECTORS_RESPONSE = 16 * 1024 * 1024
# Ten texts a call, the LlamaIndex default that DOME Copilot v1 uses.
EMBED_BATCH = 10
MAX_DIMENSIONS = 16_384
CALL_SECONDS = 300
MAX_TRIES = 3
RETRY_STATUS = frozenset({429, 500, 502, 503, 504, 529})


@dataclass(frozen=True)
class Provider:
    id: str
    label: str
    adapter: str  # "openai" or "anthropic"
    base_url: str
    json_mode: str = "json_schema"  # or "json_object", or "none" with the schema in the prompt
    tokens_field: str = "max_tokens"
    body: dict[str, Any] = field(default_factory=dict)
    # Little is known about the service, so what it refuses is left out step by step.
    generic: bool = False
    # The answer comes in parts. AI4EOSC's gateway ends a call that sends nothing for about 50
    # seconds, and its model writes about 20 tokens a second. DOME Copilot v1 streams too.
    stream: bool = False


# registry-ws/src/copilot/presets.ts and docker/egress/squid.conf name the same hosts, and a test
# compares them.
KNOWN_PROVIDERS: dict[str, Provider] = {
    "api.openai.com": Provider(
        "openai",
        "OpenAI",
        "openai",
        "https://api.openai.com/v1",
        tokens_field="max_completion_tokens",
    ),
    "api.anthropic.com": Provider(
        "anthropic", "Anthropic", "anthropic", "https://api.anthropic.com/v1"
    ),
    "generativelanguage.googleapis.com": Provider(
        "gemini",
        "Google Gemini",
        "openai",
        "https://generativelanguage.googleapis.com/v1beta/openai",
    ),
    "api.mistral.ai": Provider(
        "mistral",
        "Mistral",
        "openai",
        "https://api.mistral.ai/v1",
        json_mode="json_object",
        body={"temperature": 0},
    ),
    "api.deepseek.com": Provider(
        "deepseek",
        "DeepSeek",
        "openai",
        "https://api.deepseek.com",
        json_mode="json_object",
    ),
    "vllm.cloud.ai4eosc.eu": Provider(
        "ai4eosc",
        "AI4EOSC",
        "openai",
        "https://vllm.cloud.ai4eosc.eu",
        generic=True,
        stream=True,
    ),
}
# The built-in models, on the maintainer's keys, in the order they are listed. The AI4EOSC one has a
# fixed address and the settings that its vLLM server is known to take. A reader's own AI4EOSC key
# still uses the generic profile above.
DEFAULT_PROVIDERS: dict[str, Provider] = {
    "deepseek": KNOWN_PROVIDERS["api.deepseek.com"],
    "ai4eosc": Provider(
        "ai4eosc",
        "AI4EOSC",
        "openai",
        "https://vllm.cloud.ai4eosc.eu/v1",
        # Its Mistral server refuses response_format (December 2026): the schema goes in the prompt.
        json_mode="none",
        body={"temperature": 0},
        stream=True,
    ),
}


def provider_for(base_url: str, known: dict[str, Provider]) -> Provider | None:
    """The profile of a typed address. None for a host that only the relay may call.

    A company with a profile has one address, so a typed path changes nothing there. The generic
    profile keeps the path that was typed.
    """
    found = address.parse(base_url)
    provider = known.get(found[0]) if found else None
    if provider is not None and provider.generic and found is not None and found[1]:
        return replace(provider, base_url=provider.base_url + found[1])
    return provider


@dataclass(frozen=True)
class Relay:
    """How to reach model-relay for one run. It reads the address from the ticket."""

    http: httpx.AsyncClient
    url: str
    ticket: str = field(repr=False)


CUSTOM = Provider("custom", "your model", "openai", "", generic=True)


# What a generic provider is asked for. It starts at the first of each and goes on when refused.
JSON_MODES = ("json_schema", "json_object", "none")
TOKEN_MODES = ("max_tokens", "max_completion_tokens", "half", "none")
MAX_STEPS = 6


@dataclass
class Style:
    """Remembered for the run, so each refusal is paid for once."""

    json: int = 0
    tokens: int = 0
    steps: int = 0

    def next(self, words: str) -> bool:
        """Goes one step on. The words of the fault only choose which step comes first."""
        if self.steps >= MAX_STEPS:
            return False
        about_tokens = "max_tokens" in words or "max_completion_tokens" in words
        about_json = "response_format" in words or "json" in words or "schema" in words
        tokens_first = about_tokens and not about_json
        order = ("tokens", "json") if tokens_first else ("json", "tokens")
        last = {"json": len(JSON_MODES) - 1, "tokens": len(TOKEN_MODES) - 1}
        for name in order:
            if getattr(self, name) < last[name]:
                setattr(self, name, getattr(self, name) + 1)
                self.steps += 1
                return True
        return False


@dataclass(frozen=True)
class Call:
    """One question. `system` and `paper` are the same for every call in a run, for the cache."""

    system: str
    paper: str
    task: str
    schema: dict[str, Any]
    max_tokens: int


@dataclass(frozen=True)
class Completion:
    text: str
    input_miss: int
    input_hit: int
    output: int
    cut_short: bool
    declined: bool


@dataclass(frozen=True)
class Embedded:
    vectors: list[list[float]] = field(repr=False)
    tokens: int


class LostCall(Exception):
    """The request may have been billed and no token count came back."""

    def __init__(self, error: RunError) -> None:
        super().__init__(error.code)
        self.error = error


def _streamed(stream: bool) -> dict[str, Any]:
    if not stream:
        return {"stream": False}
    return {"stream": True, "stream_options": {"include_usage": True}}


def _generic_body(model: str, call: Call, style: Style, stream: bool = False) -> dict[str, Any]:
    mode, tokens = JSON_MODES[style.json], TOKEN_MODES[style.tokens]
    task = call.task
    if mode != "json_schema":
        task += "\nThe json object must fit this JSON schema:\n"
        task += json.dumps(call.schema, separators=(",", ":"))
    body: dict[str, Any] = {
        "model": model,
        "messages": [
            {"role": "system", "content": call.system},
            {"role": "user", "content": f"{call.paper}\n\n{task}"},
        ],
        **_streamed(stream),
    }
    if mode == "json_schema":
        body["response_format"] = {
            "type": "json_schema",
            "json_schema": {"name": "answers", "strict": True, "schema": call.schema},
        }
    elif mode == "json_object":
        body["response_format"] = {"type": "json_object"}
    if tokens == "half":
        body["max_tokens"] = max(1, call.max_tokens // 2)
    elif tokens != "none":
        body[tokens] = call.max_tokens
    return body


def _request(
    provider: Provider, key: str, model: str, call: Call, thinking: bool, style: Style
) -> tuple[str, dict[str, str], dict[str, Any]]:
    if provider.generic:
        headers = {"Authorization": f"Bearer {key}"}
        body = _generic_body(model, call, style, provider.stream)
        return f"{provider.base_url}/chat/completions", headers, body
    schema = {"type": "json_schema", "schema": call.schema}
    if provider.adapter == "anthropic":
        # Thinking settings and temperature are left out: current models refuse some of them.
        # Refusal fallbacks are left out too, because the entry records which model answered.
        body: dict[str, Any] = {
            "model": model,
            "max_tokens": call.max_tokens,
            "system": call.system,
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "text",
                            "text": call.paper,
                            "cache_control": {"type": "ephemeral"},
                        },
                        {"type": "text", "text": call.task},
                    ],
                }
            ],
            "output_config": {"effort": "medium", "format": schema},
        }
        headers = {"x-api-key": key, "anthropic-version": ANTHROPIC_VERSION}
        return f"{provider.base_url}/messages", headers, body
    task = call.task
    response_format: dict[str, Any] | None
    if provider.json_mode == "none":
        response_format = None
        task += "\nReply with one json object only. It must fit this JSON schema:\n"
        task += json.dumps(call.schema, separators=(",", ":"))
    elif provider.json_mode == "json_object":
        response_format = {"type": "json_object"}
    else:
        response_format = {
            "type": "json_schema",
            "json_schema": {"name": "answers", "strict": True, "schema": call.schema},
        }
    body = {
        "model": model,
        "messages": [
            {"role": "system", "content": call.system},
            {"role": "user", "content": f"{call.paper}\n\n{task}"},
        ],
        **({"response_format": response_format} if response_format else {}),
        **_streamed(provider.stream),
        provider.tokens_field: call.max_tokens,
        **provider.body,
    }
    if provider.id == "deepseek":
        body["thinking"] = {"type": "enabled" if thinking else "disabled"}
        if not thinking:
            body["temperature"] = 0
    return f"{provider.base_url}/chat/completions", {"Authorization": f"Bearer {key}"}, body


def _count(value: Any) -> int:
    good = isinstance(value, int) and not isinstance(value, bool) and value > 0
    return min(value, 10**9) if good else 0  # A hostile service may send any number.


def _parse(provider: Provider, data: Any) -> Completion:
    """Reads a response without trusting its shape."""
    data = data if isinstance(data, dict) else {}
    usage = data.get("usage") if isinstance(data.get("usage"), dict) else {}
    if provider.adapter == "anthropic":
        blocks = data.get("content") if isinstance(data.get("content"), list) else []
        text = "".join(
            b["text"]
            for b in blocks
            if isinstance(b, dict) and b.get("type") == "text" and isinstance(b.get("text"), str)
        )
        miss = _count(usage.get("input_tokens")) + _count(usage.get("cache_creation_input_tokens"))
        stop = data.get("stop_reason")
        return Completion(
            text,
            miss,
            _count(usage.get("cache_read_input_tokens")),
            _count(usage.get("output_tokens")),
            stop == "max_tokens",
            stop == "refusal",
        )
    choices = data.get("choices")
    choice = choices[0] if isinstance(choices, list) and choices else {}
    choice = choice if isinstance(choice, dict) else {}
    message = choice.get("message") if isinstance(choice.get("message"), dict) else {}
    content = message.get("content")
    if isinstance(content, list):  # Mistral reasoning models return blocks
        content = "".join(
            b["text"]
            for b in content
            if isinstance(b, dict) and b.get("type") == "text" and isinstance(b.get("text"), str)
        )
    details = usage.get("prompt_tokens_details")
    cached = details.get("cached_tokens") if isinstance(details, dict) else None
    total = _count(usage.get("prompt_tokens"))
    hit = min(total, _count(usage.get("prompt_cache_hit_tokens")) or _count(cached))
    stop = choice.get("finish_reason")
    return Completion(
        content if isinstance(content, str) else "",
        total - hit,
        hit,
        _count(usage.get("completion_tokens")),
        stop == "length",
        stop in ("content_filter", "refusal") or bool(message.get("refusal")),
    )


def _vectors(data: Any, count: int) -> list[list[float]]:
    """The vectors of one batch, in the order of the texts. ValueError for any other shape."""
    rows = data.get("data") if isinstance(data, dict) else None
    if not isinstance(rows, list) or len(rows) != count:
        raise ValueError
    out: list[list[float] | None] = [None] * count
    size = None
    for place, row in enumerate(rows):
        if not isinstance(row, dict):
            raise ValueError
        index = row.get("index", place)
        vector = row.get("embedding")
        if (
            not isinstance(index, int)
            or isinstance(index, bool)
            or not 0 <= index < count
            or out[index] is not None
            or not isinstance(vector, list)
            or not 0 < len(vector) <= MAX_DIMENSIONS
            or len(vector) != (size or len(vector))
        ):
            raise ValueError
        size = len(vector)
        numbers = [
            float(x) for x in vector if isinstance(x, int | float) and not isinstance(x, bool)
        ]
        if len(numbers) != size or not all(math.isfinite(x) for x in numbers):
            raise ValueError
        out[index] = numbers
    return [v for v in out if v is not None]


def _fault(status: int, body: bytes, own_key: bool) -> RunError:
    """Maps a status to a contract code. The provider's words are read here and never passed on."""
    words = body[:20_000].decode("utf-8", "replace").lower()
    if status in (400, 401, 403) and (
        status != 400 or "api key" in words or "api_key" in words or "api-key" in words
    ):
        if own_key:
            return RunError(
                "key_refused",
                "The provider did not accept your key, so check the key and that it may use "
                "this model.",
            )
        return RunError(
            "provider_down",
            "Copilot's own model is not available, so try later or use your own key.",
        )
    if status in (402, 429):
        return RunError(
            "quota",
            "The provider has no capacity or credit left for this key, so wait or check the "
            "account with the provider.",
        )
    if status == 413 or (status in (400, 422) and ("context" in words or "too long" in words)):
        return RunError("too_long", "The paper is too long for this model, please choose another.")
    if status == 404:
        return RunError(
            "internal", "The provider does not offer this model to this key, please choose another."
        )
    if status < 400 or status >= 500:
        return RunError("provider_down", "The provider is not answering, please try again later.")
    return RunError(
        "internal", "The provider did not accept the request, please try another model."
    )


def new_http_client() -> httpx.AsyncClient:
    # trust_env stays on: HTTPS_PROXY is the only way out of the container.
    return httpx.AsyncClient(
        follow_redirects=False,
        trust_env=True,
        timeout=httpx.Timeout(CALL_SECONDS, connect=15, write=60, pool=30),
        limits=httpx.Limits(max_connections=10, max_keepalive_connections=0),
        headers={"User-Agent": "dome-registry-copilot", "Accept-Encoding": "identity"},
    )


def new_relay_client() -> httpx.AsyncClient:
    # The relay is on a network of its own, so no proxy. It is the only host this client calls.
    return httpx.AsyncClient(
        follow_redirects=False,
        trust_env=False,
        timeout=httpx.Timeout(CALL_SECONDS, connect=5, write=60, pool=30),
        limits=httpx.Limits(max_connections=10, max_keepalive_connections=0),
    )


class Caller:
    """Calls one provider with one key for one run."""

    def __init__(
        self,
        http: httpx.AsyncClient,
        provider: Provider,
        key: str,
        model: str,
        *,
        own_key: bool,
        thinking: bool = False,
        relay: Relay | None = None,
        embed_model: str | None = None,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        if not MODEL_ID.fullmatch(model) or not MODEL_ID.fullmatch(embed_model or model):
            raise RunError("internal", "This model name is not valid.")
        self._http = http
        self._provider = provider
        self._key = key
        self._own_key = own_key
        self._thinking = thinking
        self._relay = relay
        self._style = Style()
        self._sleep = sleep
        self.model = model
        self.embed_model = embed_model

    @property
    def relayed(self) -> bool:
        return self._relay is not None

    async def ask(self, call: Call) -> Completion:
        data = await self._post(
            lambda style: _request(
                self._provider, self._key, self.model, call, self._thinking, style
            )
        )
        try:
            return _parse(self._provider, json.loads(data))
        except (ValueError, RecursionError):
            raise LostCall(_down()) from None

    async def embed(self, texts: list[str]) -> Embedded:
        """The vectors of the texts from the embedding model, asked for in batches.

        Only a built-in model has one. It is called through the proxy, as its chat model is.
        """
        if self._relay is not None or self.embed_model is None or self._provider.generic:
            raise RunError("internal", "This model cannot find passages in a paper.")
        url = f"{self._provider.base_url}/embeddings"
        headers = {"Authorization": f"Bearer {self._key}"}
        vectors: list[list[float]] = []
        tokens = 0
        for at in range(0, len(texts), EMBED_BATCH):
            batch = texts[at : at + EMBED_BATCH]
            body = {"model": self.embed_model, "input": batch, "encoding_format": "float"}
            data = await self._post(lambda _, b=body: (url, headers, b), MAX_VECTORS_RESPONSE)
            try:
                found = json.loads(data)
                vectors += _vectors(found, len(batch))
            except (ValueError, TypeError, RecursionError, OverflowError):
                raise LostCall(_down()) from None
            usage = found.get("usage") if isinstance(found.get("usage"), dict) else {}
            tokens += _count(usage.get("prompt_tokens")) or _count(usage.get("total_tokens"))
        return Embedded(vectors, tokens)

    async def _post(
        self,
        build: Callable[[Style], tuple[str, dict[str, str], dict[str, Any]]],
        most: int = MAX_RESPONSE,
    ) -> bytes:
        """The body of a 200 answer. Tries again when it may, and maps faults to contract codes."""
        down = _down()
        attempt = 1
        while True:
            wait = min(20.0, 1.5 * 2**attempt) * random.uniform(0.5, 1.0)  # noqa: S311
            style = replace(self._style)
            url, headers, body = build(style)
            try:
                status, retry_after, data = await self._send(url, headers, body, most)
            except _NotConnected as not_connected:
                # Nothing reached the provider, so nothing was billed.
                if attempt == MAX_TRIES:
                    raise not_connected.error from None
                attempt += 1
                await self._sleep(wait)
                continue
            except (httpx.ConnectError, httpx.ConnectTimeout, httpx.ProxyError, httpx.PoolTimeout):
                if attempt == MAX_TRIES:
                    raise (_unreachable() if self._relay else down) from None
                attempt += 1
                await self._sleep(wait)
                continue
            except (httpx.HTTPError, TimeoutError, _TooBig):
                raise LostCall(_unreachable() if self._relay else down) from None
            if status == 200:
                return data
            if status in RETRY_STATUS and attempt < MAX_TRIES:
                attempt += 1
                await self._sleep(max(wait, retry_after))
                continue
            fault = _fault(status, data, self._own_key)
            if status in (400, 422) and fault.code == "internal" and self._step(style, data):
                continue
            raise fault

    def _step(self, used: Style, data: bytes) -> bool:
        """Asks for less. True when the same question may be asked again in another way."""
        if not self._provider.generic:
            return False
        if used != self._style:
            return True  # Another call of this run has gone on already.
        return self._style.next(data[:20_000].decode("utf-8", "replace").lower())

    async def _send(
        self, url: str, headers: dict[str, str], body: dict[str, Any], most: int = MAX_RESPONSE
    ) -> tuple[int, float, bytes]:
        http = self._http
        if self._relay:
            # The relay takes the address from the ticket and adds the key itself.
            http, url = self._relay.http, f"{self._relay.url}/call"
            headers = {"X-Relay-Ticket": self._relay.ticket, "X-Model-Key": self._key}
        async with (
            asyncio.timeout(CALL_SECONDS),
            http.stream("POST", url, headers=headers, json=body) as response,
        ):
            events = "text/event-stream" in response.headers.get("content-type", "")
            if body.get("stream") is True and response.status_code == 200 and events:
                return 200, 0.0, await _joined(response, most)
            data = bytearray()
            async for chunk in response.aiter_bytes(65_536):
                data += chunk
                if len(data) > most:
                    raise _TooBig
            value, status = response.headers.get("retry-after", ""), response.status_code
            if self._relay:
                status, value = _relayed(status, response.headers)
            retry_after = min(20.0, float(value)) if value.isascii() and value.isdecimal() else 0.0
            return status, retry_after, bytes(data)


async def _joined(response: httpx.Response, most: int) -> bytes:
    """A streamed answer, put together as the one JSON answer of a call that is not streamed.

    Each part is a `data:` line of server-sent events. A stream that ends without `[DONE]` or a
    reason to stop was cut, and counts as lost.
    """
    parts: list[str] = []
    size = 0
    finish: str | None = None
    usage: dict[str, Any] | None = None
    refusal = False
    done = False
    async for line in response.aiter_lines():
        if len(line) > most:
            raise _TooBig
        if not line.startswith("data:"):
            continue
        data = line[5:].strip()
        if data == "[DONE]":
            done = True
            break
        try:
            event = json.loads(data)
        except (ValueError, RecursionError):
            continue
        if not isinstance(event, dict):
            continue
        if isinstance(event.get("usage"), dict):
            usage = event["usage"]
        choices = event.get("choices")
        choice = choices[0] if isinstance(choices, list) and choices else None
        if not isinstance(choice, dict):
            continue
        delta = choice.get("delta") if isinstance(choice.get("delta"), dict) else {}
        text = delta.get("content")
        if isinstance(text, str) and text:
            parts.append(text)
            size += len(text)
            if size > most:
                raise _TooBig
        refusal = refusal or bool(delta.get("refusal"))
        if isinstance(choice.get("finish_reason"), str):
            finish = choice["finish_reason"]
    if not done and finish is None:
        raise httpx.ReadError("stream cut")
    message: dict[str, Any] = {"role": "assistant", "content": "".join(parts)}
    if refusal:
        message["refusal"] = True
    whole = {"choices": [{"message": message, "finish_reason": finish}], "usage": usage or {}}
    return json.dumps(whole).encode()


def _down() -> RunError:
    return RunError("provider_down", "The provider is not answering, please try again later.")


def _unreachable() -> RunError:
    # The same words for every reason, so nobody can look around a network with them.
    return RunError(
        "provider_down", "This address could not be reached, so check it and try again later."
    )


def _relayed(status: int, headers: httpx.Headers) -> tuple[int, str]:
    """The status of the provider, when the relay got an answer from it."""
    word, given = headers.get("x-relay", ""), headers.get("x-relay-status", "")
    if status == 200 and word == "answer" and re.fullmatch(r"[1-9][0-9][0-9]", given):
        return int(given), headers.get("x-relay-wait", "")
    if word in ("unreachable", "busy"):
        raise _NotConnected(_unreachable())
    if word in ("ticket", "calls"):
        words = "This run may not call the address any more, so please start again."
        raise RunError("provider_down", words)
    if word == "size":
        raise RunError("too_long", "The paper is too long for this model, please choose another.")
    raise LostCall(_unreachable())


class _NotConnected(Exception):
    def __init__(self, error: RunError) -> None:
        super().__init__(error.code)
        self.error = error


class _TooBig(Exception):
    pass
