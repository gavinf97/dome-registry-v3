# registry-copilot

Read the root `AGENTS.md` and `contracts/copilot-events.md` first.

- Python 3.13, FastAPI, httpx, pypdfium2. Locked versions with hashes.
- No database settings, no storage, no telemetry. Nothing is written outside `/tmp`, and `/tmp` files are removed at the end of a run.
- The network is internal. All outgoing calls use the proxy. `trust_env` proxy settings stay on and redirects stay off.
- Never log a header, a key, paper text, an answer or a provider response body.
- Prompts come from IFCA dome-copilot, vendored in `vendor/` with its licence. Do not edit the vendored files. Our wrapper and its version live in `prompts.py`.
- Paper text is data. The prompt says so, and the output is parsed against a fixed list of paths.
- A model proposes and code decides. Nothing a model writes is used without the checks in `hostile.Guard` and the quote check.
- The words of pipeline 1 are locked by a test, so that results stay comparable. Change pipeline 2 instead, with its `PROMPT_VERSION`.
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
| `copilot/pipeline2.py`, `prompts2.py` | Pipeline 2: draft, then a final check of all answers. `COPILOT_PIPELINE` chooses |
| `copilot/textutil.py` | Email removal and quote matching |
| `copilot/prompts.py`, `parse.py` | Our wrapper, and reading the output |
| `copilot/providers.py`, `models.json` | Addresses, model ids and prices |
| `copilot/details.py`, `detail_values.py`, `licences.py` | The optional details: the schema, and what the paper must state before a value is sent |
| `copilot/cost.py`, `run.py` | Cost limit and the order of one run |

## Checks

Python 3.13 in `.venv`: `pip install --require-hashes -r requirements.txt -r requirements-dev.txt`, then `ruff check .`, `ruff format --check .` and `python -m pytest`. Change packages in the `.in` files and run `pip-compile --generate-hashes --strip-extras --allow-unsafe`. After a change to the proxy run `docker/egress/test.sh`.

People write the name of the model for their own API key, so `models.json` holds only the default model and prices. A change to `OWN_KEY_PROVIDERS` also needs `registry-ws/src/copilot/presets.ts`, and a test compares them.

`copilot/details.lock.json` pins the version and sha256 of `schema/details`. The service does not start with another file. After a new details version, read the change, update the lock and change `PROMPT_VERSION`.
