"""Model providers. Base URLs are constants here. No caller can supply one."""

import asyncio
import json
import random
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

import httpx

from .errors import RunError

MODEL_ID = re.compile(r"[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,98}[A-Za-z0-9])?")
ANTHROPIC_VERSION = "2026-10-21"
MAX_RESPONSE = 2 * 1024 * 1024
CALL_SECONDS = 300
MAX_TRIES = 3
RETRY_STATUS = frozenset({429, 500, 502, 503, 504, 529})


@dataclass(frozen=True)
class Provider:
    id: str
    label: str
    adapter: str  # "openai" or "anthropic"
    base_url: str
    json_mode: str = "json_schema"  # or "json_object"
    tokens_field: str = "max_tokens"
    body: dict[str, Any] = field(default_factory=dict)


OWN_KEY_PROVIDERS: dict[str, Provider] = {
    p.id: p
    for p in (
        Provider(
            "openai",
            "OpenAI",
            "openai",
            "https://api.openai.com/v1",
            tokens_field="max_completion_tokens",
        ),
        Provider("anthropic", "Anthropic", "anthropic", "https://api.anthropic.com/v1"),
        Provider(
            "gemini",
            "Google Gemini",
            "openai",
            "https://generativelanguage.googleapis.com/v1beta/openai",
        ),
        Provider(
            "mistral",
            "Mistral",
            "openai",
            "https://api.mistral.ai/v1",
            json_mode="json_object",
            body={"temperature": 0},
        ),
    )
}
DEFAULT_PROVIDERS: dict[str, Provider] = {
    p.id: p
    for p in (
        Provider(
            "deepseek",
            "DeepSeek",
            "openai",
            "https://api.deepseek.com",
            json_mode="json_object",
        ),
    )
}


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


class LostCall(Exception):
    """The request may have been billed and no token count came back."""

    def __init__(self, error: RunError) -> None:
        super().__init__(error.code)
        self.error = error


def _request(
    provider: Provider, key: str, model: str, call: Call, thinking: bool
) -> tuple[str, dict[str, str], dict[str, Any]]:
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
    if provider.json_mode == "json_object":
        response_format: dict[str, Any] = {"type": "json_object"}
    else:
        response_format = {
            "type": "json_schema",
            "json_schema": {"name": "answers", "strict": True, "schema": call.schema},
        }
    body = {
        "model": model,
        "messages": [
            {"role": "system", "content": call.system},
            {"role": "user", "content": f"{call.paper}\n\n{call.task}"},
        ],
        "response_format": response_format,
        "stream": False,
        provider.tokens_field: call.max_tokens,
        **provider.body,
    }
    if provider.id == "deepseek":
        body["thinking"] = {"type": "enabled" if thinking else "disabled"}
        if not thinking:
            body["temperature"] = 0
    return f"{provider.base_url}/chat/completions", {"Authorization": f"Bearer {key}"}, body


def _count(value: Any) -> int:
    return value if isinstance(value, int) and not isinstance(value, bool) and value > 0 else 0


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
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        if not MODEL_ID.fullmatch(model):
            raise RunError("internal", "This model name is not valid.")
        self._http = http
        self._provider = provider
        self._key = key
        self._own_key = own_key
        self._thinking = thinking
        self._sleep = sleep
        self.model = model

    async def ask(self, call: Call) -> Completion:
        url, headers, body = _request(self._provider, self._key, self.model, call, self._thinking)
        down = RunError("provider_down", "The provider is not answering, please try again later.")
        for attempt in range(1, MAX_TRIES + 1):
            wait = min(20.0, 1.5 * 2**attempt) * random.uniform(0.5, 1.0)  # noqa: S311
            try:
                status, retry_after, data = await self._send(url, headers, body)
            except (httpx.ConnectError, httpx.ConnectTimeout, httpx.ProxyError, httpx.PoolTimeout):
                # Nothing reached the provider, so nothing was billed.
                if attempt == MAX_TRIES:
                    raise down from None
                await self._sleep(wait)
                continue
            except (httpx.HTTPError, TimeoutError, _TooBig):
                raise LostCall(down) from None
            if status == 200:
                try:
                    return _parse(self._provider, json.loads(data))
                except (ValueError, RecursionError):
                    raise LostCall(down) from None
            if status in RETRY_STATUS and attempt < MAX_TRIES:
                await self._sleep(max(wait, retry_after))
                continue
            raise _fault(status, data, self._own_key)
        raise down

    async def _send(
        self, url: str, headers: dict[str, str], body: dict[str, Any]
    ) -> tuple[int, float, bytes]:
        async with (
            asyncio.timeout(CALL_SECONDS),
            self._http.stream("POST", url, headers=headers, json=body) as response,
        ):
            data = bytearray()
            async for chunk in response.aiter_bytes(65_536):
                data += chunk
                if len(data) > MAX_RESPONSE:
                    raise _TooBig
            value = response.headers.get("retry-after", "")
            retry_after = min(20.0, float(value)) if value.isdigit() else 0.0
            return response.status_code, retry_after, bytes(data)


class _TooBig(Exception):
    pass
