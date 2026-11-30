"""One run: read, check, draft. Sends events and keeps nothing."""

import asyncio
import contextlib
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Any

from . import detail_values, parse, prompts
from .cost import Ledger, estimate_tokens
from .details import schema as details_schema
from .errors import RunError
from .fields import PATHS, SECTION_LABELS, SECTIONS
from .pdf import MAX_CHARACTERS, fault, read_pages
from .providers import Call, Caller, Completion, LostCall
from .textutil import QuoteFinder, clean, strip_emails

log = logging.getLogger("copilot.run")
Emit = Callable[[dict[str, Any]], Awaitable[None]]

PARALLEL_SECTIONS = 2
HEARTBEAT_SECONDS = 15
RUN_SECONDS = 1200
GATE_TOKENS = 4_000
SECTION_TOKENS = 12_000
THINKING_EXTRA = 12_000
LEAST_GATE = 500
LEAST_SECTION = 4_000


@dataclass
class Job:
    caller: Caller
    ledger: Ledger
    pdf_gate: asyncio.Semaphore
    pdfs: list[Path] = field(default_factory=list)
    text: str | None = field(default=None, repr=False)
    title: str | None = field(default=None, repr=False)
    thinking: bool = False
    task: str = "answers"


class Run:
    def __init__(self, job: Job, emit: Emit) -> None:
        self._job = job
        self._emit = emit
        self._done = 0
        self._handled = 0
        self._details = job.task == "details"
        self._total = len(details_schema().details) if self._details else len(PATHS)
        self._system = prompts.details_system_prompt() if self._details else prompts.system_prompt()
        self._has_pages = True
        self._documents: list[list[str]] = []
        self._paper = ""
        self._paper_tokens = 0

    async def execute(self) -> None:
        """Runs to the end. Faults become events. Only a cancel gets out."""
        beat = asyncio.create_task(self._heartbeat())
        try:
            async with asyncio.timeout(RUN_SECONDS):
                await self._steps()
        except RunError as error:
            await self._last_usage()
            await self._error(error, fatal=True)
        except TimeoutError:
            await self._last_usage()
            await self._error(
                RunError("provider_down", "The run took too long and was stopped."), fatal=True
            )
        except Exception as error:
            log.error("run failed with %s", type(error).__name__)
            await self._last_usage()
            await self._error(
                RunError("internal", "Something went wrong. Nothing was saved. Try again."),
                fatal=True,
            )
        finally:
            beat.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await beat

    async def _heartbeat(self) -> None:
        while True:
            await asyncio.sleep(HEARTBEAT_SECONDS)
            await self._progress()

    async def _steps(self) -> None:
        await self._stage("reading", "Reading the paper.")
        await self._read()
        await self._emit(
            {
                "type": "started",
                "model": self._job.caller.model,
                "promptVersion": prompts.PROMPT_VERSION,
                "pages": sum(len(d) for d in self._documents) if self._has_pages else 0,
                "characters": sum(len(p) for d in self._documents for p in d),
            }
        )
        await self._stage("checking", "Checking that the paper uses machine learning.")
        await self._check()
        await self._stage("drafting", "Drafting details." if self._details else "Drafting answers.")
        await self._progress()
        await self._draft()
        await self._emit({"type": "done", "answers": self._done})

    async def _read(self) -> None:
        job = self._job
        if job.text is not None:
            self._has_pages = False
            text = clean(job.text)
            if len(text) > MAX_CHARACTERS:
                raise fault("too_long")
            if len("".join(text.split())) < 200:
                raise RunError("no_text", "The open full text is empty. Add the PDF instead.")
            self._documents = [[strip_emails(text)]]
        else:
            for number, path in enumerate(job.pdfs):
                try:
                    async with job.pdf_gate:
                        pages = await read_pages(path)
                except RunError as error:
                    if number == 0:
                        raise
                    note = f"Supplementary file {number} was left out. {error.message}"
                    await self._error(RunError(error.code, note), fatal=False)
                    pages = []
                finally:
                    path.unlink(missing_ok=True)
                self._documents.append([strip_emails(p) for p in pages])
        if sum(len(p) for d in self._documents for p in d) > MAX_CHARACTERS:
            raise RunError(
                "too_long",
                f"The files together are longer than {MAX_CHARACTERS:,} characters. "
                "Remove a supplementary file.",
            )
        title = strip_emails(clean(job.title)) if job.title else None
        self._paper = prompts.paper_block(self._documents, title, pages=self._has_pages)
        self._paper_tokens = estimate_tokens(self._system + self._paper)
        self._finder = QuoteFinder(self._documents)
        if self._details:
            self._evidence = detail_values.Evidence(self._documents)

    async def _ask(self, task: str, schema: dict[str, Any], wanted: int, least: int) -> Completion:
        job = self._job
        if job.thinking:
            wanted += THINKING_EXTRA
        expected = self._paper_tokens + estimate_tokens(task)
        while True:
            try:
                limit, held = job.ledger.hold(expected, wanted, least)
                break
            except RunError:
                # The worst cost of another call is held back. Wait for its real cost.
                if not job.ledger.waiting:
                    raise
                await asyncio.sleep(0.2)
        call = Call(self._system, self._paper, task, schema, limit)
        try:
            result = await job.caller.ask(call)
        except LostCall as lost:
            job.ledger.lost(held)
            await self._usage()
            raise lost.error from None
        except RunError:
            job.ledger.release(held)
            raise
        except asyncio.CancelledError:
            job.ledger.lost(held)
            raise
        job.ledger.settle(held, result.input_miss, result.input_hit, result.output)
        counted = result.input_miss + result.input_hit
        if counted:
            # The provider's own count replaces the cautious estimate for later calls.
            self._paper_tokens = max(1, int(counted * 1.05))
        await self._usage()
        return result

    async def _ask_json[T](
        self,
        task: str,
        schema: dict[str, Any],
        wanted: int,
        least: int,
        read: Callable[[str], T],
    ) -> T:
        """Asks once, and once more when the output is blank, cut short or not valid JSON."""
        for suffix in ("", prompts.RETRY_LINE):
            result = await self._ask(task + suffix, schema, wanted, least)
            if result.declined:
                raise RunError("internal", "The model declined to answer. Try another model.")
            try:
                return read(result.text)
            except parse.BadOutput:
                log.info("output not usable, cut short %s", result.cut_short)
        raise RunError("internal", "The model did not give answers in a usable form. Try again.")

    async def _check(self) -> None:
        answer, reason = await self._ask_json(
            prompts.gate_task(), prompts.gate_schema(), GATE_TOKENS, LEAST_GATE, parse.gate
        )
        await self._emit({"type": "gate", "isMachineLearning": answer, "reason": reason})
        if not answer:
            raise RunError(
                "not_ml",
                "Copilot found no machine learning method in this paper. If that is wrong, fill in "
                "the form by hand.",
            )

    async def _draft(self) -> None:
        slots = asyncio.Semaphore(PARALLEL_SECTIONS)
        first: RunError | None = None
        try:
            async with asyncio.TaskGroup() as group:
                for name in SECTIONS:
                    group.create_task(self._section(name, slots))
        except* RunError as faults:
            first = next(e for e in faults.exceptions if isinstance(e, RunError))
        if first is not None:
            raise first

    async def _section(self, name: str, slots: asyncio.Semaphore) -> None:
        draft = self._section_details if self._details else self._section_answers
        async with slots:
            try:
                await draft(name)
            except RunError as error:
                if error.code not in ("internal", "cost_cap"):
                    raise
                label = SECTION_LABELS[name]
                await self._error(
                    RunError(error.code, f"The {label} section has no drafts. {error.message}"),
                    fatal=False,
                )
                return
        await self._progress()

    async def _section_answers(self, name: str) -> None:
        answers = await self._ask_json(
            prompts.section_task(name),
            prompts.section_schema(name),
            SECTION_TOKENS,
            LEAST_SECTION,
            lambda text: parse.section(text, name),
        )
        for answer in answers:
            place = self._find(answer)
            self._done += 1
            self._handled += 1
            await self._emit(
                {
                    "type": "answer",
                    "path": answer.path,
                    "value": answer.value,
                    **self._source(answer, place),
                }
            )

    async def _section_details(self, name: str) -> None:
        schema = details_schema()
        drafts = await self._ask_json(
            prompts.details_task(name),
            prompts.details_schema(name),
            SECTION_TOKENS,
            LEAST_SECTION,
            lambda text: detail_values.read_section(text, schema, name),
        )
        for draft in drafts:
            place = self._find(draft)
            value = detail_values.typed(draft, schema, self._evidence, place)
            if value is None:
                continue
            if value == "not_reported":
                # Nothing in the paper can support that it says nothing.
                draft, place = replace(draft, quote=None, page=None, document=0), None
            self._done += 1
            await self._emit(
                {
                    "type": "detail",
                    "path": draft.detail.path,
                    "key": draft.detail.key,
                    "value": value,
                    **self._source(draft, place),
                }
            )
        self._handled += len(schema.section(name))

    def _find(self, draft: parse.Answer | detail_values.Draft) -> tuple[int, int] | None:
        if not draft.quote:
            return None
        return self._finder.find(draft.quote, draft.document, draft.page)

    def _source(
        self, draft: parse.Answer | detail_values.Draft, place: tuple[int, int] | None
    ) -> dict[str, Any]:
        """The quote and where it is. A place that was found replaces what the model said."""
        document, page = place or (draft.document, draft.page)
        if document >= len(self._documents):
            document, page = 0, None
        if place is None and page and page > len(self._documents[document]):
            page = None
        return {
            "quote": draft.quote,
            "page": page if self._has_pages and draft.quote else None,
            "document": document,
            "quoteVerified": place is not None,
        }

    async def _stage(self, stage: str, message: str) -> None:
        await self._emit({"type": "stage", "stage": stage, "message": message})

    async def _progress(self) -> None:
        await self._emit({"type": "progress", "done": self._handled, "total": self._total})

    async def _usage(self) -> None:
        ledger = self._job.ledger
        await self._emit(
            {
                "type": "usage",
                "inputTokens": ledger.input_tokens,
                "outputTokens": ledger.output_tokens,
                "costUsd": ledger.cost_usd,
            }
        )

    async def _last_usage(self) -> None:
        # A call that was cancelled counts in full, and no event has said so yet.
        ledger = self._job.ledger
        if ledger.input_tokens or ledger.spent:
            await self._usage()

    async def _error(self, error: RunError, *, fatal: bool) -> None:
        await self._emit(
            {"type": "error", "code": error.code, "message": error.message, "fatal": fatal}
        )
