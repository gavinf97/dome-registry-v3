"""The models of one provider, so that a person can pick a name from a list, as in DOME Copilot.

A known company is asked through the proxy for named hosts. Any other host is asked by model-relay,
with the ticket that registry-ws signed. Only the model names come back, never the reply itself.
"""

import asyncio
import json
from typing import Any

import httpx

from . import providers as catalogue
from .errors import RunError

MAX_MODELS = 5_000
MAX_LIST = 4 * 1024 * 1024
LIST_SECONDS = 20


def read(data: Any) -> list[str]:
    """The model names of an OpenAI-style list, each once and sorted. Raises ValueError."""
    items = data.get("data") if isinstance(data, dict) else data
    if not isinstance(items, list):
        raise ValueError("no list")
    found: set[str] = set()
    for item in items[:MAX_MODELS]:
        name = item.get("id") if isinstance(item, dict) else None
        if not isinstance(name, str):
            continue
        # Gemini writes its names with a "models/" in front, and a call takes them without it.
        name = name.removeprefix("models/")
        if catalogue.MODEL_ID.fullmatch(name):
            found.add(name)
    return sorted(found, key=str.lower)


def fault(status: int) -> RunError:
    if status in (401, 403):
        return RunError("key_refused", "The provider did not accept the key, so check it.")
    if status in (404, 405):
        return RunError(
            "internal", "This address does not list its models, so type the model name instead."
        )
    if status == 429:
        return RunError("quota", "The provider is busy, so wait a moment or type the model name.")
    return RunError(
        "provider_down", "The provider could not list its models, so type the model name."
    )


def _headers(provider: catalogue.Provider, key: str) -> dict[str, str]:
    if provider.adapter == "anthropic":
        return {"x-api-key": key, "anthropic-version": catalogue.ANTHROPIC_VERSION}
    return {"Authorization": f"Bearer {key}"}


async def _fetch(http: httpx.AsyncClient, url: str, headers: dict[str, str]) -> httpx.Response:
    async with asyncio.timeout(LIST_SECONDS), http.stream("GET", url, headers=headers) as reply:
        data = bytearray()
        async for chunk in reply.aiter_bytes(65_536):
            data += chunk
            if len(data) > MAX_LIST:
                raise RunError("provider_down", "The list of models is too long to read.")
        return httpx.Response(reply.status_code, headers=reply.headers, content=bytes(data))


async def list_models(
    http: httpx.AsyncClient,
    provider: catalogue.Provider | None,
    key: str,
    relay: catalogue.Relay | None = None,
) -> list[str]:
    """The names, or RunError. `provider` is None for a host that only the relay may call."""
    try:
        if provider is not None:
            reply = await _fetch(http, f"{provider.base_url}/models", _headers(provider, key))
            status = reply.status_code
        elif relay is not None:
            headers = {"X-Relay-Ticket": relay.ticket, "X-Model-Key": key}
            async with asyncio.timeout(LIST_SECONDS + 5):
                reply = await relay.http.post(f"{relay.url}/models", headers=headers)
            status = _relayed(reply)
        else:
            raise RunError("internal", "This address cannot be used.")
    except (httpx.HTTPError, TimeoutError):
        raise RunError(
            "provider_down", "The provider could not list its models, so type the model name."
        ) from None
    if status != 200:
        raise fault(status)
    try:
        return read(json.loads(reply.content))
    except (ValueError, RecursionError):
        raise RunError(
            "internal", "The provider sent a list that could not be read, so type the name."
        ) from None


def _relayed(reply: httpx.Response) -> int:
    word, given = reply.headers.get("x-relay", ""), reply.headers.get("x-relay-status", "")
    if reply.status_code == 200 and word == "answer" and given.isdecimal() and len(given) == 3:
        return int(given)
    if word in ("unreachable", "lost", "busy"):
        raise RunError(
            "provider_down", "This address could not be reached, so check it and try again later."
        )
    return 502
