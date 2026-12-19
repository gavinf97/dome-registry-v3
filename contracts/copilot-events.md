# Copilot contract

## registry-ws to registry-copilot

`POST http://registry-copilot:8000/extract`, multipart. Header `X-Copilot-Key` holds the shared key. Header `X-Model-Key` holds the reader's own key when there is one. Neither header is ever logged.

| Part | Content |
|---|---|
| `request` | `{ runId, provider: 'default:deepseek'|'default:ai4eosc'|'own', baseUrl?, model?, ticket?, title?, maxCostUsd, publication?, pipeline? }`. `baseUrl` is the address of an OpenAI-compatible API. Known hosts are called through the named proxy. Any other host goes to `model-relay`, with the `ticket` that `registry-ws` signed for this run and host. `registry-ws` sends `pipeline` only when a person chose it for their own model, and evaluation uses it too |
| `pdf` | One file or more, with no limit on the number. The first is the paper. 20 MB each, 200 MB together, checked by content. A supplement that would take the text over 600,000 characters is left out, with an `error` that is not fatal |
| `text` | Optional. Open full text as plain text, in place of `pdf` |

`provider` names one of the built-in models or the reader's own. `default` alone is still read as `default:deepseek`.

`GET /health` returns `{ status, defaults: [{ id, model, embedModel?, pipeline, available }], defaultModel, defaultAvailable, promptVersion, relayAvailable }`. `defaults` lists the built-in models in a fixed order, and `defaultModel` and `defaultAvailable` describe the first one.

The service keeps nothing after the response ends. If `registry-ws` goes away, the run stops. `registry-ws` itself keeps reading when the browser leaves, and keeps the answers for 365 days.

## Ticket and relay

`ticket` is `base64url(JSON { runId, base, exp }) + '.' + base64url(HMAC-SHA256(relay_key, first part))`. `registry-ws` and `model-relay` hold `relay_key`. Copilot only passes the ticket on. `POST http://model-relay:8001/call` with headers `X-Relay-Ticket` and `X-Model-Key` and the JSON body sends one request to `base + /chat/completions`. The relay allows 40 calls for each ticket, HTTPS on port 443 only, no redirects, and an answer of up to 2 MB. Its replies carry `X-Relay`, `X-Relay-Status` and `X-Relay-Wait`.

## Events

One JSON object on each line, `application/x-ndjson`. `registry-ws` passes these to the browser unchanged, except that it adds `runId` to `started` and `proof` to each `answer`. The browser returns `proof`, `value`, `quote` and `page` unchanged when it saves the answer. If any of them changed, the answer is recorded as edited and the quote is not kept.

| `type` | Fields |
|---|---|
| `started` | `model`, `promptVersion`, `pages`, `characters` |
| `warning` | `code`: `hidden_instructions`, `hidden_text`, `ai_instructions`, `odd_characters`, `repeated_text`, `scan`, `not_drawn`, `answer_removed`; `message`; `document`; `page` or null |
| `stage` | `stage`: `reading`, `indexing`, `checking`, `drafting`, `reviewing`; `message` |
| `gate` | `isMachineLearning`: boolean, `reason` |
| `answer` | `path` such as `dataset/provenance`, `value`, `quote` or null, `page` or null, `document`: 0 for the paper, `quoteVerified`: boolean |
| `review` | Pipelines 2 and 3, after the answers. `kind`: `wrong`, `unsupported`, `contradiction`, `repeated`, `wrong_field`, `missed`, `other_model`; `paths`; `reason`; `changed`: true when the answer was replaced |
| `publication` | Only when asked for with `publication: true`, in pipeline 2. `field`: `title`, `authors`, `year`, `doi`, `pmid`, `pmcid`; `value`; `page` or null. Printed word for word on the first two pages, or left out. A DOI is added to an entry only when its record has the same title |
| `progress` | `done`, `total` |
| `usage` | `inputTokens`, `outputTokens`, `costUsd` or null |
| `error` | `code`: `bad_pdf`, `no_text`, `not_ml`, `key_refused`, `quota`, `provider_down`, `too_long`, `cost_cap`, `internal`; `message`; `fatal`: boolean |
| `done` | `answers`: count |

Rules

- `value` is Markdown for one schema field: one bullet for each item with a bold label, and its entries on nested bullets. The model sends it as a list of lines, which the service joins with line breaks. When the paper says nothing, `value` is `Not enough information is available`, `quote` is null and `quoteVerified` is false.
- `quoteVerified` is true only when the quote is found in the extracted text after white space, hyphen and ligature folding.
- Messages are plain sentences. They never include provider response bodies, keys or paper text.

## Hostile papers

A paper is never trusted. Before any model call the service leaves out text that a reader cannot see, unseen characters, fake markers and padding. It refuses a file that is only padding. It finds sentences that speak to AI tools and reports their page. They stay in the text, but a value that rests on one of them is made blank. After a call, a link that is not in the paper is removed, and a value that repeats our prompt or an order is made blank. `warning` messages are fixed sentences. The codes and pages are kept with the run and shown to the people who review the entry.

## Pipelines

Each built-in model has its own pipeline. DeepSeek uses 2 and AI4EOSC uses 3. `COPILOT_PIPELINE` is `1` or `2` and sets the pipeline of a reader's own model. Compose sets 2. Pipeline 1 sends each section's answers as they come. Pipeline 2 drafts, compares all 21 answers with the paper in one more call, and then sends them. The model only proposes: a change is used when its quote is in the paper, or when it empties an answer whose own quote is not. If that call fails, the drafts are sent with an `error` that is not fatal. A details run is the same in all three.

Pipeline 3 is the AI4EOSC model, after the method of the DOME Copilot paper (decision 0010). It cuts the text into passages and indexes them with an embedding model. During `indexing` no passage leaves the service except to the embedding model. One call writes a short card of the paper's own task, model, data and evaluation, and of the models it only uses or cites. Each of the 21 fields then gets the passages closest to its question that fit in the call, best first and at most eight, the card, and one call, with `progress` after each. There is no last call over all the answers and no `reviewing` stage: on AI4EOSC it emptied right answers (study of December 2026). AI4EOSC takes one run at a time; a run that waits says so in a `stage` event of `reading` every 15 seconds. Passages, vectors and the card are kept only in memory and never sent to `registry-ws`. `promptVersion` in `started` says which words were used.

## Second step: details

`request` gains `task`: `answers` (default) or `details`. A `details` run skips nothing else: same limits, gate, quote check and cost cap. It sends `detail` events in place of `answer` events:

| `type` | Fields |
|---|---|
| `detail` | `path`, `key`, `value` (typed as in `schema/details`), `quote` or null, `page` or null, `document`, `quoteVerified` |

A detail that the paper does not report is left out, except `yes_no`, which sends `not_reported`. `registry-ws` adds `proof`. `POST /copilot/runs` gains the form field `task`. `runs/latest` returns the newest run of any task, with `task` and, for a details run, `details` in place of `answers`.
