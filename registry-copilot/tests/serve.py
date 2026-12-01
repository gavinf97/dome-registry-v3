"""Runs the real service with its providers and the relay pointed at a fake one.

Arguments: PORT FAKE_URL.
"""

import sys
from dataclasses import replace

from copilot.app import create_app
from copilot.providers import DEFAULT_PROVIDERS, KNOWN_PROVIDERS
from copilot.server import serve
from copilot.settings import Settings

port, fake = int(sys.argv[1]), sys.argv[2]
settings = Settings(
    shared_key="s" * 40,
    default_key="sk-default-canary-000000",
    default_provider="deepseek",
    default_model="deepseek-flash",
    pipeline=sys.argv[3] if len(sys.argv) > 3 else "1",
)
serve(
    create_app(
        settings,
        own={k: replace(p, base_url=fake) for k, p in KNOWN_PROVIDERS.items()},
        default=replace(DEFAULT_PROVIDERS["deepseek"], base_url=fake),
        relay_url=fake,
    ),
    "127.0.0.1",
    port,
)
