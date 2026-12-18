"""Calls the model addresses that people give. A separate container: it reads no PDF and holds no
provider key and no shared key.

registry-ws signs a ticket that names the address of a run. Copilot passes the ticket on and cannot
make one, so what is in a paper cannot choose where data goes. contracts/copilot-events.md has the
interface. Nothing about a call is logged except that it ended and how.
"""

import asyncio
import base64
import contextlib
import hmac
import json
import logging
import re
import time
from collections.abc import Callable
from typing import Any

import httpx
from fastapi import FastAPI, Request
from starlette.requests import ClientDisconnect
from starlette.responses import JSONResponse, Response

from . import address
from .server import serve
from .settings import secret

log = logging.getLogger("copilot.relay")

PROXY_HOST, PROXY_PORT = "egress-open", 3128
CALLS_A_TICKET = 40
CALLS_AT_ONCE = 8
MAX_BODY = 6 * 1024 * 1024
MAX_RESPONSE = 2 * 1024 * 1024
MAX_AHEAD = 3600
BODY_SECONDS = 60
CALL_SECONDS = 290
LIST_SECONDS = 20
# Some lists, such as OpenRouter's, describe each model and run to megabytes.
MAX_LIST = 4 * 1024 * 1024
MODELS = "/models"
_KEY = re.compile(r"[\x21-\x7e]{8,512}")
_TICKET = re.compile(r"([A-Za-z0-9_-]{20,1000})\.([A-Za-z0-9_-]{43})")


class Refused(Exception):
    def __init__(self, status: int, why: str) -> None:
        super().__init__(why)
        self.status = status
        self.why = why


def encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def read_ticket(key: bytes, ticket: str, now: float) -> tuple[str, int, str]:
    """The run, the time it ends and the address, or Refused. The signature is checked first."""
    match = _TICKET.fullmatch(ticket)
    given = match[2] if match else ""
    body = match[1] if match else ""
    right = encode(hmac.digest(key, body.encode(), "sha256"))
    if not hmac.compare_digest(given, right):
        raise Refused(401, "ticket")
    try:
        data = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
        run, base, end = data["runId"], data["base"], data["exp"]
    except (ValueError, TypeError, KeyError):
        raise Refused(401, "ticket") from None
    if not isinstance(run, str) or not isinstance(base, str) or type(end) is not int:
        raise Refused(401, "ticket")
    found = address.parse(base)
    # Only the one written form, so that a signed address has one meaning.
    if found is None or base != f"https://{found[0]}{found[1]}":
        raise Refused(401, "ticket")
    if not now < end <= now + MAX_AHEAD:
        raise Refused(401, "ticket")
    return run, end, base


async def _read_body(request: Request) -> bytes:
    body = bytearray()
    async with asyncio.timeout(BODY_SECONDS):
        async for chunk in request.stream():
            body += chunk
            if len(body) > MAX_BODY:
                raise Refused(413, "size")
    try:
        data = json.loads(body)
    except (ValueError, RecursionError):
        raise Refused(400, "body") from None
    if not isinstance(data, dict) or not isinstance(data.get("messages"), list):
        raise Refused(400, "body")
    return bytes(body)


def new_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(
        # The proxy is fixed here. A setting of the container cannot change it.
        proxy=f"http://{PROXY_HOST}:{PROXY_PORT}",
        trust_env=False,
        verify=True,
        follow_redirects=False,
        timeout=httpx.Timeout(CALL_SECONDS, connect=20, write=60, pool=30),
        limits=httpx.Limits(max_connections=CALLS_AT_ONCE, max_keepalive_connections=0),
        headers={"User-Agent": "dome-registry-copilot", "Accept-Encoding": "identity"},
    )


async def _proxy_listens() -> bool:
    try:
        async with asyncio.timeout(1.5):
            _, writer = await asyncio.open_connection(PROXY_HOST, PROXY_PORT)
    except (OSError, TimeoutError):
        return False
    writer.close()
    return True


async def _call(
    client: httpx.AsyncClient, url: str, key: str, body: bytes | None
) -> tuple[int, bytes, str]:
    """A POST of `body`, or a GET of the list of models when there is none."""
    headers = {"Authorization": f"Bearer {key}"}
    if body is not None:
        headers["Content-Type"] = "application/json"
    method, seconds = ("POST", CALL_SECONDS) if body is not None else ("GET", LIST_SECONDS)
    most = MAX_RESPONSE if body is not None else MAX_LIST
    data = bytearray()
    async with (
        asyncio.timeout(seconds),
        client.stream(method, url, headers=headers, content=body) as response,
    ):
        # Identity was asked for. Packed data could grow without limit when it is opened.
        if response.headers.get("content-encoding", "identity").lower() != "identity":
            raise httpx.DecodingError("packed")
        async for chunk in response.aiter_raw(65_536):
            data += chunk
            if len(data) > most:
                raise httpx.DecodingError("size")
        wait = response.headers.get("retry-after", "")
        return response.status_code, bytes(data), wait if re.fullmatch(r"[0-9]{1,4}", wait) else "0"


def create_app(
    relay_key: str,
    *,
    client: httpx.AsyncClient | None = None,
    proxy_listens: Callable[[], Any] = _proxy_listens,
    now: Callable[[], float] = time.time,
) -> FastAPI:
    """`client`, `proxy_listens` and `now` exist for tests."""
    http = client or new_client()
    key = relay_key.encode()
    used: dict[str, tuple[int, int]] = {}  # run: calls, end
    running = 0
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    def count(run: str, end: int) -> None:
        for old in [r for r, (_, until) in used.items() if until <= now()]:
            del used[old]
        calls, until = used.get(run, (0, end))
        if calls >= CALLS_A_TICKET:
            raise Refused(429, "calls")
        used[run] = (calls + 1, max(until, end))

    @app.exception_handler(Exception)
    async def failed(_: Request, error: Exception) -> Response:
        log.error("request failed with %s", type(error).__name__)
        return _no(500, "internal")

    @app.get("/health")
    async def health() -> dict[str, Any]:
        return {"status": "ok", "ready": bool(await proxy_listens())}

    @app.post("/call")
    async def call(request: Request) -> Response:
        return await _relay(request, list_models=False)

    @app.post("/models")
    async def models(request: Request) -> Response:
        """The list of models at the address of the ticket, so a person can pick a name."""
        return await _relay(request, list_models=True)

    async def _relay(request: Request, *, list_models: bool) -> Response:
        nonlocal running
        try:
            ticket = request.headers.get("x-relay-ticket", "")
            run, end, base = read_ticket(key, ticket, now())
            model_key = request.headers.get("x-model-key", "")
            if not _KEY.fullmatch(model_key):
                raise Refused(400, "key")
            if running >= CALLS_AT_ONCE:
                raise Refused(503, "busy")
            running += 1
            try:
                body = None if list_models else await _read_body(request)
                count(run, end)
                return await _send(request, base, model_key, body)
            finally:
                running -= 1
        except Refused as no:
            log.info("call refused, %s", no.why)
            return _no(no.status, no.why)
        except (ClientDisconnect, TimeoutError):
            return _no(408, "body")

    async def _send(request: Request, base: str, model_key: str, body: bytes | None) -> Response:
        url = base + (address.SUFFIX if body is not None else MODELS)
        work = asyncio.create_task(_call(http, url, model_key, body))
        gone = asyncio.create_task(_gone(request))
        try:
            await asyncio.wait({work, gone}, return_when=asyncio.FIRST_COMPLETED)
            if not work.done():
                log.info("caller went away, call stopped")
                return _no(499, "gone")
            try:
                status, data, wait = work.result()
            except (httpx.ConnectError, httpx.ConnectTimeout, httpx.ProxyError, httpx.PoolTimeout):
                # One answer for every reason, so that nobody can look around with it.
                log.info("call not connected")
                return _no(502, "unreachable")
            except (httpx.HTTPError, TimeoutError):
                log.info("call lost")
                return _no(502, "lost")
            log.info("call ended with %s", status)
            headers = {"X-Relay": "answer", "X-Relay-Status": str(status), "X-Relay-Wait": wait}
            return Response(data, 200, headers, "application/octet-stream")
        finally:
            for task in (work, gone):
                task.cancel()
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await task

    return app


async def _gone(request: Request) -> None:
    while (await request.receive())["type"] != "http.disconnect":
        pass


def _no(status: int, why: str) -> Response:
    return JSONResponse({"detail": "Not possible."}, status, {"X-Relay": why})


def main() -> None:
    key = secret("relay_key")
    if key is None or len(key) < 32:
        raise SystemExit("Secret relay_key is missing or too short")
    serve(create_app(key), "0.0.0.0", 8001)  # noqa: S104


if __name__ == "__main__":
    main()
