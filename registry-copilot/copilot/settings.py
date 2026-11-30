"""Settings, read once at start. Error messages name a setting and never its value."""

import os
from dataclasses import dataclass, field
from pathlib import Path

from .providers import DEFAULT_PROVIDERS, MODEL_ID


@dataclass(frozen=True)
class Settings:
    shared_key: str = field(repr=False)
    default_key: str | None = field(repr=False)
    default_provider: str
    default_model: str
    default_thinking: bool = False
    max_runs: int = 2
    pipeline: str = "1"


def _secret(folder: Path, name: str) -> str | None:
    try:
        return (folder / name).read_text(encoding="utf-8").strip() or None
    except FileNotFoundError:
        return None


def load() -> Settings:
    folder = Path(os.environ.get("COPILOT_SECRETS_DIR", "/run/secrets"))
    shared = _secret(folder, "copilot_shared_key")
    if shared is None or len(shared) < 32:
        raise SystemExit("Secret copilot_shared_key is missing or too short")
    base = os.environ.get("COPILOT_DEFAULT_BASE_URL", "https://api.deepseek.com").rstrip("/")
    # The address must be one this code already knows. A setting cannot add a new one.
    provider = next((p.id for p in DEFAULT_PROVIDERS.values() if p.base_url == base), None)
    if provider is None:
        raise SystemExit("COPILOT_DEFAULT_BASE_URL is not a provider this service knows")
    model = os.environ.get("COPILOT_DEFAULT_MODEL", "deepseek-flash")
    if not MODEL_ID.fullmatch(model):
        raise SystemExit("COPILOT_DEFAULT_MODEL is not a valid model id")
    thinking = os.environ.get("COPILOT_DEFAULT_THINKING", "disabled")
    if thinking not in ("enabled", "disabled"):
        raise SystemExit("COPILOT_DEFAULT_THINKING must be enabled or disabled")
    pipeline = os.environ.get("COPILOT_PIPELINE", "1")
    if pipeline not in ("1", "2"):
        raise SystemExit("COPILOT_PIPELINE must be 1 or 2")
    return Settings(
        shared_key=shared,
        default_key=_secret(folder, "deepseek_api_key"),
        default_provider=provider,
        default_model=model,
        default_thinking=thinking == "enabled",
        pipeline=pipeline,
    )
