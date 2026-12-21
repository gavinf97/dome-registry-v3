"""Runs the real service with its providers and the relay pointed at a fake one.

Arguments: PORT FAKE_URL [MODE] [BUILTINS]. MODE, an id or an old pipeline number, is that of
DeepSeek and of a reader's own model. BUILTINS is a comma list, "deepseek,ai4eosc" when left out;
"ai4eosc-nokey" sets AI4EOSC up without its key.
"""

import sys
from dataclasses import replace

from copilot import mode_short_context, modes, run
from copilot.app import create_app
from copilot.providers import DEFAULT_PROVIDERS, KNOWN_PROVIDERS
from copilot.server import serve
from copilot.settings import AI4EOSC_EMBED_MODEL, AI4EOSC_MODEL, Builtin, Settings

# The waits after a blank reply or a provider that is down are cut short, so tests stay quick.
run.BUSY_WAITS = (0.05, 0.05, 0.05)
mode_short_context.DOWN_WAITS = (0.05, 0.05, 0.05)

port, fake = int(sys.argv[1]), sys.argv[2]
mode = modes.of(sys.argv[3] if len(sys.argv) > 3 else "small").id
names = (sys.argv[4] if len(sys.argv) > 4 else "deepseek,ai4eosc").split(",")
made = {
    "deepseek": Builtin("deepseek", "sk-default-canary-000000", "deepseek-flash", mode),
    "ai4eosc": Builtin(
        "ai4eosc",
        "ai4eosc-default-canary-000000",
        AI4EOSC_MODEL,
        "short-context",
        embed_model=AI4EOSC_EMBED_MODEL,
        free=True,
        at_once=1,
    ),
}
made["ai4eosc-nokey"] = replace(made["ai4eosc"], key=None)
settings = Settings(shared_key="s" * 40, builtins=tuple(made[n] for n in names), mode=mode)
serve(
    create_app(
        settings,
        own={k: replace(p, base_url=fake) for k, p in KNOWN_PROVIDERS.items()},
        defaults={k: replace(p, base_url=fake) for k, p in DEFAULT_PROVIDERS.items()},
        relay_url=fake,
    ),
    "127.0.0.1",
    port,
)
