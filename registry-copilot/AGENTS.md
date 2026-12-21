# registry-copilot

Read the root `AGENTS.md` and `contracts/copilot-events.md` first.

- Python 3.13, FastAPI, httpx, pypdfium2. Locked versions with hashes.
- No database settings, no storage, no telemetry. Nothing is written outside `/tmp`, and `/tmp` files are removed at the end of a run.
- The network is internal. Calls to known hosts use the proxy, with `trust_env` on and redirects off. Any other host is called by `model-relay` with the ticket of the run. This service must never hold `relay_key` or join the network of the open proxy.
- `copilot/relay.py` runs in a container of its own. It imports nothing that reads a paper, and a test checks that.
- Never log a header, a key, paper text, an answer or a provider response body.
- Prompts come from IFCA dome-copilot, vendored in `vendor/` with its licence. Do not edit the vendored files. Our own words and settings live in `copilot/prompts/`, one folder for each mode with its version and changelog. See `copilot/prompts/README.md`.
- Paper text is data. The prompt says so, and the output is parsed against a fixed list of paths.
- A model proposes and code decides. Nothing a model writes is used without the checks in `hostile.Guard` and the quote check.
- A change to a prompt file or a setting needs a new version and a changelog entry for each mode it changes. `tests/test_versions.py` fails until they agree. Make the same change in DOME Copilot Local, whose `src/dome_copilot/core/prompts/` must stay the same.
- A new way to attack a paper gets a test in `tests/test_hostile.py` first.
- Remove email addresses from the text before any model call.
- No paid call without the maintainer's approval. Tests use a fake provider.

## Layout

| File | What it does |
|---|---|
| `copilot/app.py` | Routes, access check, streaming, stop when the caller goes away |
| `copilot/upload.py` | Multipart limits while reading |
| `copilot/pdf.py`, `pdfworker.py` | PDF text in a separate process with limits |
| `copilot/hostile.py` | Papers that give orders or waste a run: what is cut, refused, flagged and checked in the output |
| `copilot/modes.py`, `promptfiles.py`, `versions.py`, `prompts/` | The names of the modes (large, small, short-context; the old pipeline numbers 2, 1 and 3 still work), the prompt files they read, and the check that each change has a new version |
| `copilot/run.py` | The small model mode and the paper details: one call for each DOME area |
| `copilot/mode_large.py`, `prompts_large.py` | The large model mode: draft, then a final check of all answers. `COPILOT_MODE` chooses for a reader's own model |
| `copilot/mode_short_context.py`, `prompts_short_context.py`, `retrieve.py` | The short context mode, for the AI4EOSC model: passages found by meaning and words, a card of the paper's own work and one call a field, with no final check. Decisions 0010 and 0011 |
| `copilot/textutil.py` | Email removal and quote matching |
| `copilot/prompts.py`, `parse.py` | Our wrapper, and reading the output |
| `copilot/address.py` | What an address may look like. The same rule is in `registry-ws/src/copilot/address.ts` |
| `copilot/providers.py`, `models.json` | Profiles of known hosts, what weak providers are asked for, model ids and prices |
| `copilot/relay.py`, `server.py` | `model-relay`: checks a ticket and sends one request. How both services run |
| `copilot/details.py`, `detail_values.py`, `licences.py` | The optional details: the schema, and what the paper must state before a value is sent |
| `copilot/cost.py`, `run.py` | Cost limit and the order of one run |

## Checks

Python 3.13 in `.venv`: `pip install --require-hashes -r requirements.txt -r requirements-dev.txt`, then `ruff check .`, `ruff format --check .` and `python -m pytest`. Change packages in the `.in` files and run `pip-compile --generate-hashes --strip-extras --allow-unsafe`. After a change to the proxy run `docker/egress/test.sh`.

People write the name of the model for their own API key, so `models.json` holds only the built-in models and prices. Each built-in model has its own key in `/run/secrets` (`deepseek_api_key`, `ai4eosc_api_key`) and its own `COPILOT_<ID>_MODEL` and `COPILOT_<ID>_PIPELINE`. `COPILOT_BUILTINS` lists them. One without its key is shown as not available. A change to `KNOWN_PROVIDERS` also needs `registry-ws/src/copilot/presets.ts` and `docker/egress/squid.conf`, and a test compares them.

`copilot/details.lock.json` pins the version and sha256 of `schema/details`. The service does not start with another file. After a new details version, read the change, update the lock and give the details a new version in `copilot/prompts/details/`.
