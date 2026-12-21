"""The HTTP service. POST /extract and GET /health, as in contracts/copilot-events.md."""

import asyncio
import contextlib
import hmac
import json
import logging
import re
import shutil
import tempfile
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI, Request
from starlette.requests import ClientDisconnect
from starlette.responses import JSONResponse, Response
from starlette.types import Receive, Scope, Send

from . import modes
from . import providers as catalogue
from .cost import Ledger, now_utc, rate_for
from .details import schema as details_schema
from .errors import RunError
from .mode_short_context import make
from .models import list_models
from .run import Job
from .settings import Builtin, Settings
from .upload import MAX_BODY, BadUpload, Upload, receive

log = logging.getLogger("copilot.app")
RELAY_SECONDS = 10
# A run in line says so this often, so the caller knows it is still there.
LINE_SECONDS = 15
IN_LINE = "Waiting for another run on this model to finish, yours starts next."
RELAY_WAIT = 1.5
_KEY = re.compile(r"[\x21-\x7e]{8,512}")


class EventStream(Response):
    """Sends events as they come and stops the run when the caller goes away."""

    media_type = "application/x-ndjson"

    def __init__(self, start: Callable[[Any], Any], cleanup: Callable[[], None]) -> None:
        super().__init__(media_type=self.media_type)
        self._start = start
        self._cleanup = cleanup

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        queue: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue(maxsize=100)

        async def work() -> None:
            try:
                await self._start(queue.put)
            finally:
                # Shielded put would block on a full queue after a cancel, so do not wait.
                with contextlib.suppress(asyncio.QueueFull):
                    queue.put_nowait(None)

        async def gone() -> None:
            while (await receive())["type"] != "http.disconnect":
                pass

        worker: asyncio.Task | None = None
        watcher: asyncio.Task | None = None
        try:
            worker = asyncio.create_task(work())
            watcher = asyncio.create_task(gone())
            headers = [
                (b"content-type", b"application/x-ndjson"),
                (b"cache-control", b"no-store"),
            ]
            await send({"type": "http.response.start", "status": 200, "headers": headers})
            while True:
                item = asyncio.create_task(queue.get())
                await asyncio.wait({item, watcher, worker}, return_when=asyncio.FIRST_COMPLETED)
                if watcher.done():
                    item.cancel()
                    log.info("caller went away, run stopped")
                    return
                if not item.done() and worker.done() and queue.empty():
                    item.cancel()
                    break
                event = await item
                if event is None:
                    break
                line = json.dumps(event, ensure_ascii=False, separators=(",", ":")) + "\n"
                await send(
                    {
                        "type": "http.response.body",
                        "body": line.encode("utf-8", "replace"),
                        "more_body": True,
                    }
                )
            # Before the end is sent, so nothing is left once the caller sees it.
            self._cleanup()
            await send({"type": "http.response.body", "body": b"", "more_body": False})
        except OSError:
            log.info("caller went away, run stopped")
        finally:
            for task in (worker, watcher):
                if task is not None:
                    task.cancel()
            # Deleting the files must not wait for a task that is slow to end.
            self._cleanup()
            for task in (worker, watcher):
                if task is not None:
                    with contextlib.suppress(asyncio.CancelledError, Exception):
                        await task


class RelayWatch:
    """Whether model-relay and its proxy answer. Asked at most every ten seconds."""

    def __init__(self, http: httpx.AsyncClient, url: str) -> None:
        self._http, self._url = http, url
        self._asked = float("-inf")
        self._ready = False
        self._task: asyncio.Task | None = None

    async def ready(self) -> bool:
        if self._task is None and time.monotonic() - self._asked >= RELAY_SECONDS:
            self._task = asyncio.create_task(self._ask())
        if self._task is not None:
            # A relay that is away must not hold up the health answer.
            await asyncio.wait({self._task}, timeout=RELAY_WAIT)
        return self._ready

    async def _ask(self) -> None:
        try:
            response = await self._http.get(f"{self._url}/health", timeout=3)
            body = response.json() if response.status_code == 200 else None
            self._ready = isinstance(body, dict) and body.get("ready") is True
        except (httpx.HTTPError, ValueError):
            self._ready = False
        finally:
            self._asked = time.monotonic()
            self._task = None


def create_app(
    settings: Settings,
    *,
    http: httpx.AsyncClient | None = None,
    own: dict[str, catalogue.Provider] | None = None,
    defaults: dict[str, catalogue.Provider] | None = None,
    relay_url: str = catalogue.RELAY_URL,
) -> FastAPI:
    """`own`, `defaults` and `relay_url` exist for tests, which point them at local fakes."""
    details_schema()  # A changed schema file stops the start.
    known = own or catalogue.KNOWN_PROVIDERS
    built_in = defaults or catalogue.DEFAULT_PROVIDERS
    client = http or catalogue.new_http_client()
    relay_client = catalogue.new_relay_client()
    relay = RelayWatch(relay_client, relay_url)
    pdf_gate = asyncio.Semaphore(1)
    # A model that takes one run at a time has a line: runs wait in it, and one more is refused.
    lanes = {b.id: asyncio.Semaphore(b.at_once) for b in settings.builtins if b.at_once}
    waiting = dict.fromkeys(lanes, 0)
    running = 0
    relaying = 0
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    def available(builtin: Builtin) -> bool:
        priced = builtin.free or rate_for(builtin.model, now_utc()) is not None
        return bool(builtin.key) and priced

    def described(builtin: Builtin) -> dict[str, Any]:
        found = {"id": builtin.id, "model": builtin.model}
        if builtin.embed_model and builtin.mode == modes.SHORT_CONTEXT.id:
            found["embedModel"] = builtin.embed_model
        return {**found, "mode": builtin.mode, "available": available(builtin)}

    @app.exception_handler(Exception)
    async def failed(_: Request, error: Exception) -> Response:
        log.error("request failed with %s", type(error).__name__)
        return JSONResponse({"detail": "Something went wrong."}, 500)

    @app.get("/health")
    async def health() -> dict[str, Any]:
        first = settings.builtins[0]
        return {
            "status": "ok",
            "defaults": [described(b) for b in settings.builtins],
            "defaultModel": first.model,
            "defaultAvailable": available(first),
            "promptVersion": modes.prompt_version(settings.mode),
            "modes": modes.described(),
            "relayAvailable": await relay.ready(),
        }

    def caller_for(request: Request, data: dict[str, Any]) -> catalogue.Caller:
        builtin = builtin_of(settings, data)
        if builtin is not None:
            if not available(builtin) or builtin.key is None:
                raise BadUpload(503, "Copilot's own model is not available.")
            if data.get("model") not in (None, builtin.model):
                raise BadUpload(400, "Copilot's own model cannot be changed.")
            return catalogue.Caller(
                client,
                built_in[builtin.id],
                builtin.key,
                builtin.model,
                own_key=False,
                thinking=builtin.thinking,
                embed_model=builtin.embed_model,
            )
        key = request.headers.get("x-model-key", "")
        if not _KEY.fullmatch(key):
            raise BadUpload(400, "Add your key for this provider.")
        model = data.get("model")
        if not model:
            raise BadUpload(400, "Add the name of the model.")
        provider = catalogue.provider_for(data["baseUrl"], known)
        if provider is not None:
            return catalogue.Caller(client, provider, key, model, own_key=True)
        ticket = data.get("ticket")
        if ticket is None:
            raise BadUpload(400, "This address cannot be used.")
        way = catalogue.Relay(relay_client, relay_url, ticket)
        return catalogue.Caller(client, catalogue.CUSTOM, key, model, own_key=True, relay=way)

    @app.post("/models")
    async def models(request: Request) -> Response:
        """The models at a person's own address, with their key. Nothing is kept."""
        given = request.headers.get("x-copilot-key", "").encode("latin-1", "replace")
        if not hmac.compare_digest(given, settings.shared_key.encode()):
            return JSONResponse({"detail": "Not allowed."}, 401)
        key = request.headers.get("x-model-key", "")
        if not _KEY.fullmatch(key):
            return JSONResponse({"detail": "Add your key for this provider."}, 400)
        try:
            data = json.loads(await request.body())
        except (ValueError, RecursionError):
            data = None
        base = data.get("baseUrl") if isinstance(data, dict) else None
        ticket = data.get("ticket") if isinstance(data, dict) else None
        if not isinstance(base, str) or len(base) > 200:
            return JSONResponse({"detail": "This address cannot be used."}, 400)
        provider = catalogue.provider_for(base, known)
        way = None
        if provider is None:
            if not isinstance(ticket, str) or len(ticket) > 2000:
                return JSONResponse({"detail": "This address cannot be used."}, 400)
            way = catalogue.Relay(relay_client, relay_url, ticket)
        try:
            names = await list_models(client, provider, key, way)
        except RunError as error:
            return JSONResponse({"detail": error.message, "code": error.code}, 502)
        return JSONResponse({"models": names})

    @app.post("/extract")
    async def extract(request: Request) -> Response:
        nonlocal running, relaying
        given = request.headers.get("x-copilot-key", "").encode("latin-1", "replace")
        if not hmac.compare_digest(given, settings.shared_key.encode()):
            return JSONResponse({"detail": "Not allowed."}, 401)
        length = request.headers.get("content-length", "0")
        if not length.isdecimal() or int(length[:20]) > MAX_BODY:
            return JSONResponse({"detail": "The upload is too large."}, 413)
        if running >= settings.max_runs:
            return JSONResponse(
                {"detail": "Copilot is busy, please try again in a few minutes."}, 503
            )
        running += 1
        relayed = False
        folder = Path(tempfile.mkdtemp(prefix="copilot-"))
        cleaned = False

        def cleanup() -> None:
            nonlocal running, relaying, cleaned
            if cleaned:
                return
            cleaned = True
            running -= 1
            relaying -= relayed
            shutil.rmtree(folder, ignore_errors=True)

        try:
            content_type = request.headers.get("content-type", "")
            upload = await receive(request.stream(), content_type, folder)
            caller = caller_for(request, upload.request)
            # A slow host that a person typed must leave room for the other models.
            if caller.relayed:
                # One place stays for an AI4EOSC run waiting in line, one for another model.
                if relaying >= max(1, settings.max_runs - 2):
                    raise BadUpload(503, "Copilot is busy, please try again in a few minutes.")
                relaying += 1
                relayed = True
        except BadUpload as bad:
            cleanup()
            return JSONResponse({"detail": bad.message}, bad.status)
        except RunError as error:
            cleanup()
            return JSONResponse({"detail": error.message}, 400)
        except ClientDisconnect:
            cleanup()
            return Response(status_code=400)
        except BaseException:
            cleanup()
            raise
        builtin = builtin_of(settings, upload.request)
        mode = upload.request.get("mode") or (builtin.mode if builtin else settings.mode)
        job = _job(upload, caller, builtin, pdf_gate)
        lane = lanes.get(builtin.id) if builtin else None
        if lane is None:
            return EventStream(lambda emit: make(job, emit, mode).execute(), cleanup)
        name = builtin.id if builtin else ""
        if lane.locked() and waiting[name] >= 1:
            cleanup()
            return JSONResponse(
                {"detail": "Copilot is busy, please try again in a few minutes."}, 503
            )

        async def in_line(emit: Callable[[dict[str, Any]], Any]) -> None:
            waiting[name] += 1
            try:
                while lane.locked():
                    await emit({"type": "stage", "stage": "reading", "message": IN_LINE})
                    with contextlib.suppress(TimeoutError):
                        await asyncio.wait_for(lane.acquire(), LINE_SECONDS)
                        break
                else:
                    await lane.acquire()
            finally:
                waiting[name] -= 1
            try:
                await make(job, emit, mode).execute()
            finally:
                lane.release()

        return EventStream(in_line, cleanup)

    return app


def builtin_of(settings: Settings, data: dict[str, Any]) -> Builtin | None:
    """The built-in model that a request names, or None for a reader's own model.

    A built-in model that is not set up here is refused as not available.
    """
    provider = data["provider"]
    if provider == "own":
        return None
    name = "deepseek" if provider == "default" else provider.removeprefix("default:")
    builtin = settings.builtin(name)
    if builtin is None:
        raise BadUpload(503, "Copilot's own model is not available.")
    return builtin


def _job(
    upload: Upload, caller: catalogue.Caller, builtin: Builtin | None, pdf_gate: asyncio.Semaphore
) -> Job:
    priced = builtin is not None
    return Job(
        caller=caller,
        ledger=Ledger(
            caller.model,
            float(upload.request["maxCostUsd"]),
            priced,
            free=builtin is not None and builtin.free,
        ),
        pdf_gate=pdf_gate,
        pdfs=upload.pdfs,
        text=upload.text,
        title=upload.request.get("title"),
        task=upload.request.get("task", "answers"),
        publication=upload.request.get("publication", False),
        thinking=builtin is not None and builtin.thinking,
    )
