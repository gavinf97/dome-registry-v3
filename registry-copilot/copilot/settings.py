"""Settings, read once at start. Error messages name a setting and never its value."""

import os
from dataclasses import dataclass, field
from pathlib import Path

from .providers import DEFAULT_PROVIDERS, MODEL_ID

# The ids of the DOME Copilot paper. The ones served now are set with the settings below. If these
# ids are gone, AI4EOSC documents the lasting aliases AI4EOSC/default (chat) and
# AI4EOSC/default-embeddings, which follow whatever models it serves then.
AI4EOSC_MODEL = "AI4EOSC/mistralai/Mistral-Small-3.1-24B-Instruct-2503"
AI4EOSC_EMBED_MODEL = "AI4EOSC/Qwen/Qwen3-Embedding-4B"


@dataclass(frozen=True)
class Builtin:
    """One built-in model, on the maintainer's key. Without its key it is not available."""

    id: str
    key: str | None = field(repr=False)
    model: str
    pipeline: str
    embed_model: str | None = None
    thinking: bool = False
    # No price per token, so the run counts tokens and costs nothing, whatever the model id.
    free: bool = False
    # Runs of this model at the same time, others wait in line. 0 for no limit of its own.
    at_once: int = 0


@dataclass(frozen=True)
class Settings:
    shared_key: str = field(repr=False)
    builtins: tuple[Builtin, ...]
    # One AI4EOSC run, one waiting for it, and one on another model.
    max_runs: int = 3
    # The pipeline of a reader's own model.
    pipeline: str = "1"

    def builtin(self, name: str) -> Builtin | None:
        return next((b for b in self.builtins if b.id == name), None)


def secret(name: str) -> str | None:
    folder = Path(os.environ.get("COPILOT_SECRETS_DIR", "/run/secrets"))
    try:
        return (folder / name).read_text(encoding="utf-8").strip() or None
    except FileNotFoundError:
        return None


def _first(names: tuple[str, ...]) -> str | None:
    """The first of the settings that is set. The older name of a setting comes last."""
    return next((n for n in names if os.environ.get(n)), None)


def _model(names: tuple[str, ...], fallback: str) -> str:
    found = _first(names)
    model = os.environ[found] if found else fallback
    if not MODEL_ID.fullmatch(model):
        raise SystemExit(f"{found or names[0]} is not a valid model id")
    return model


def _pipeline(names: tuple[str, ...], fallback: str, allowed: tuple[str, ...]) -> str:
    found = _first(names)
    pipeline = os.environ[found] if found else fallback
    if pipeline not in allowed:
        choices = f"{', '.join(allowed[:-1])} or {allowed[-1]}"
        raise SystemExit(f"{found or names[0]} must be {choices}")
    return pipeline


def _deepseek() -> Builtin:
    base = os.environ.get("COPILOT_DEFAULT_BASE_URL", "https://api.deepseek.com").rstrip("/")
    # The address must be the one this code already knows. A setting cannot add a new one.
    if base != DEFAULT_PROVIDERS["deepseek"].base_url:
        raise SystemExit("COPILOT_DEFAULT_BASE_URL is not a provider this service knows")
    found = _first(("COPILOT_DEEPSEEK_THINKING", "COPILOT_DEFAULT_THINKING"))
    thinking = os.environ[found] if found else "disabled"
    if thinking not in ("enabled", "disabled"):
        raise SystemExit(f"{found} must be enabled or disabled")
    return Builtin(
        id="deepseek",
        key=secret("deepseek_api_key"),
        model=_model(("COPILOT_DEEPSEEK_MODEL", "COPILOT_DEFAULT_MODEL"), "deepseek-flash"),
        # Before there were two built-in models, COPILOT_PIPELINE set this one too.
        pipeline=_pipeline(("COPILOT_DEEPSEEK_PIPELINE", "COPILOT_PIPELINE"), "2", ("1", "2")),
        thinking=thinking == "enabled",
    )


def _ai4eosc() -> Builtin:
    return Builtin(
        id="ai4eosc",
        key=secret("ai4eosc_api_key"),
        model=_model(("COPILOT_AI4EOSC_MODEL",), AI4EOSC_MODEL),
        embed_model=_model(("COPILOT_AI4EOSC_EMBED_MODEL",), AI4EOSC_EMBED_MODEL),
        pipeline=_pipeline(("COPILOT_AI4EOSC_PIPELINE",), "3", ("1", "2", "3")),
        free=True,
        # Under load AI4EOSC sends blank replies and fields are lost (December 2026).
        at_once=1,
    )


_BUILTINS = {"deepseek": _deepseek, "ai4eosc": _ai4eosc}


def load() -> Settings:
    shared = secret("copilot_shared_key")
    if shared is None or len(shared) < 32:
        raise SystemExit("Secret copilot_shared_key is missing or too short")
    names = [n.strip() for n in os.environ.get("COPILOT_BUILTINS", "deepseek,ai4eosc").split(",")]
    names = [n for n in names if n]
    if not names or len(set(names)) != len(names) or set(names) - set(_BUILTINS):
        raise SystemExit("COPILOT_BUILTINS must name deepseek, ai4eosc or both")
    pipeline = os.environ.get("COPILOT_PIPELINE", "1")
    if pipeline not in ("1", "2"):
        raise SystemExit("COPILOT_PIPELINE must be 1 or 2")
    return Settings(
        shared_key=shared,
        builtins=tuple(_BUILTINS[n]() for n in names),
        pipeline=pipeline,
    )
