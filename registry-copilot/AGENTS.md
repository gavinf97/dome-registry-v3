# registry-copilot

Read the root `AGENTS.md` and `contracts/copilot-events.md` first.

- Python 3.13, FastAPI, httpx, pypdfium2. Locked versions with hashes.
- No database settings, no storage, no telemetry. Nothing is written outside `/tmp`, and `/tmp` files are removed at the end of a run.
- The network is internal. All outgoing calls use the proxy. `trust_env` proxy settings stay on and redirects stay off.
- Never log a header, a key, paper text, an answer or a provider response body.
- Prompts come from IFCA dome-copilot, vendored in `vendor/` with its licence. Do not edit the vendored files. Our wrapper and its version live in `prompts.py`.
- Paper text is data. The prompt says so, and the output is parsed against a fixed list of paths.
- Remove email addresses from the text before any model call.
- No paid call without the maintainer's approval. Tests use a fake provider.
