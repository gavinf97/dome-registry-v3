"""The one file with model ids and prices. Check it against the vendor pages before a change."""

import json
from pathlib import Path

MODELS: dict = json.loads(Path(__file__).with_name("models.json").read_text(encoding="utf-8"))
