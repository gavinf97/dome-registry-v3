# Copilot contract

## registry-ws to registry-copilot

`POST http://registry-copilot:8000/extract`, multipart. Header `X-Copilot-Key` holds the shared key. Header `X-Model-Key` holds the reader's own key when there is one. Neither header is ever logged.

| Part | Content |
|---|---|
| `request` | `{ runId, provider: 'default'|'openai'|'anthropic'|'gemini'|'mistral', model?, title?, maxCostUsd }` |
| `pdf` | 1 to 4 files. The first is the paper. 20 MB each, checked by content |
| `text` | Optional. Open full text as plain text, in place of `pdf` |

`GET /health` returns `{ status, defaultModel, defaultAvailable, promptVersion }`.

The service keeps nothing after the response ends. If `registry-ws` goes away, the run stops. `registry-ws` itself keeps reading when the browser leaves, and keeps the answers for 30 days.

## Events

One JSON object on each line, `application/x-ndjson`. `registry-ws` passes these to the browser unchanged, except that it adds `runId` to `started` and `proof` to each `answer`. The browser returns `proof`, `value`, `quote` and `page` unchanged when it saves the answer. If any of them changed, the answer is recorded as edited and the quote is not kept.

| `type` | Fields |
|---|---|
| `started` | `model`, `promptVersion`, `pages`, `characters` |
| `stage` | `stage`: `reading`, `checking`, `drafting`; `message` |
| `gate` | `isMachineLearning`: boolean, `reason` |
| `answer` | `path` such as `dataset/provenance`, `value`, `quote` or null, `page` or null, `document`: 0 for the paper, `quoteVerified`: boolean |
| `progress` | `done`, `total` |
| `usage` | `inputTokens`, `outputTokens`, `costUsd` or null |
| `error` | `code`: `bad_pdf`, `no_text`, `not_ml`, `key_refused`, `quota`, `provider_down`, `too_long`, `cost_cap`, `internal`; `message`; `fatal`: boolean |
| `done` | `answers`: count |

Rules

- `value` is plain text for one schema field. When the paper says nothing, `value` is `Not enough information is available`, `quote` is null and `quoteVerified` is false.
- `quoteVerified` is true only when the quote is found in the extracted text after white space, hyphen and ligature folding.
- Messages are plain sentences. They never include provider response bodies, keys or paper text.

## Second step: details

`request` gains `task`: `answers` (default) or `details`. A `details` run skips nothing else: same limits, gate, quote check and cost cap. It sends `detail` events in place of `answer` events:

| `type` | Fields |
|---|---|
| `detail` | `path`, `key`, `value` (typed as in `schema/details`), `quote` or null, `page` or null, `document`, `quoteVerified` |

A detail that the paper does not report is left out, except `yes_no`, which sends `not_reported`. `registry-ws` adds `proof`. `POST /copilot/runs` gains the form field `task`. `runs/latest` returns the newest run of any task, with `task` and, for a details run, `details` in place of `answers`.
