# Copilot contract

## registry-ws to registry-copilot

`POST http://registry-copilot:8000/extract`, multipart. Header `X-Copilot-Key` holds the shared key. Header `X-Model-Key` holds the reader's own key when there is one. Neither header is ever logged.

| Part | Content |
|---|---|
| `request` | `{ runId, provider: 'default:deepseek'|'default:ai4eosc'|'own', baseUrl?, model?, ticket?, title?, maxCostUsd, publication?, mode?, pipeline? }`. `baseUrl` is the address of an OpenAI-compatible API. Known hosts are called through the named proxy. Any other host goes to `model-relay`, with the `ticket` that `registry-ws` signed for this run and host. `mode` is `large` or `small`: the short context mode needs the embedding model of a built-in model, so an own model cannot ask for it. `registry-ws` sends a mode only when a person chose it for their own model, and never for details. It sends `mode` to a service whose health lists modes, and otherwise the old `pipeline` (`small` is `1`, `large` is `2`). The service still reads `pipeline` (`1`, `2`, `3`), and evaluation uses it too |
| `pdf` | One file or more, with no limit on the number. The first is the paper. 20 MB each, 200 MB together, checked by content. A supplement that would take the text over 600,000 characters is left out, with an `error` that is not fatal |
| `text` | Optional. Open full text as plain text, in place of `pdf` |

`provider` names one of the built-in models or the reader's own. `default` alone is still read as `default:deepseek`.

`GET /health` returns `{ status, defaults: [{ id, model, embedModel?, mode, available }], defaultModel, defaultAvailable, promptVersion, relayAvailable, modes }`. `mode` is the id of the mode the built-in model uses, and an older service sent `pipeline` in its place. `defaults` lists the built-in models in a fixed order, and `defaultModel` and `defaultAvailable` describe the first one. `modes` is `[{ id, label, version }]`: `large` (Large model), `small` (Small model), `short-context` (Short context) and `details` (Paper details), in that order, each with the semantic version of its prompts. The prompts of a version are in dome-copilot-local at the tag `prompts-<id>-<version>`, in `src/dome_copilot/core/prompts/<id>` with its `settings.json` and `CHANGELOG.md`, and the shared words in `src/dome_copilot/core/prompts/shared`. `registry-ws` keeps a mode only when `id` is lower case letters, digits and hyphens, up to 30, `version` is `MAJOR.MINOR.PATCH`, and `label` is plain text, cut to 60 characters. It keeps 10 at most. An older service sends no `modes`, which is read as an empty list. `GET /api/copilot/modes` passes the list on to anyone, without a sign-in.

The service keeps nothing after the response ends. If `registry-ws` goes away, the run stops. `registry-ws` itself keeps reading when the browser leaves, and keeps the answers for 365 days.

## Ticket and relay

`ticket` is `base64url(JSON { runId, base, exp }) + '.' + base64url(HMAC-SHA256(relay_key, first part))`. `registry-ws` and `model-relay` hold `relay_key`. Copilot only passes the ticket on. `POST http://model-relay:8001/call` with headers `X-Relay-Ticket` and `X-Model-Key` and the JSON body sends one request to `base + /chat/completions`. The relay allows 40 calls for each ticket, HTTPS on port 443 only, no redirects, and an answer of up to 2 MB. Its replies carry `X-Relay`, `X-Relay-Status` and `X-Relay-Wait`.

## Events

One JSON object on each line, `application/x-ndjson`. `registry-ws` passes these to the browser unchanged, except that it adds `runId` to `started` and `proof` to each `answer`. The browser returns `proof`, `value`, `quote` and `page` unchanged when it saves the answer. If any of them changed, the answer is recorded as edited and the quote is not kept.

| `type` | Fields |
|---|---|
| `started` | `model`, `promptVersion`, `pages`, `characters`. `promptVersion` is `<mode id>@<version>`, such as `large@1.0.0`, `short-context@1.0.0` or `details@1.0.0`. Runs before the modes had names keep forms such as `ifca-e157c7b/p2.5` |
| `warning` | `code`: `hidden_instructions`, `hidden_text`, `ai_instructions`, `odd_characters`, `repeated_text`, `scan`, `not_drawn`, `answer_removed`; `message`; `document`; `page` or null |
| `stage` | `stage`: `reading`, `indexing`, `checking`, `drafting`, `reviewing`; `message` |
| `gate` | `isMachineLearning`: boolean, `reason` |
| `answer` | `path` such as `dataset/provenance`, `value`, `quote` or null, `page` or null, `document`: 0 for the paper, `quoteVerified`: boolean |
| `review` | The large model mode, after the answers. `kind`: `wrong`, `unsupported`, `contradiction`, `repeated`, `wrong_field`, `missed`, `other_model`; `paths`; `reason`; `changed`: true when the answer was replaced |
| `publication` | Only when asked for with `publication: true`, in the large model mode. `field`: `title`, `authors`, `year`, `doi`, `pmid`, `pmcid`; `value`; `page` or null. Printed word for word on the first two pages, or left out. A DOI is added to an entry only when its record has the same title |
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

## Modes

Copilot drafts the 21 answers in one of three modes. Each built-in model has its own: DeepSeek uses the large model mode and AI4EOSC the short context mode. `COPILOT_MODE` sets the mode of a reader's own model when they choose none, `small` or `large`, and compose sets `large`. The old `COPILOT_PIPELINE` is still read, by its number, and when no `COPILOT_DEEPSEEK_MODE` is set it sets the DeepSeek mode too. `COPILOT_AI4EOSC_MODE` sets the AI4EOSC mode. A person may choose small or large for their own model.

| id | Label | Old number | What it does |
|---|---|---|---|
| `large` | Large model | 2 | Reads the whole paper and drafts all 21 answers in one call. One more call checks all answers together against the paper. The model only proposes: a change is used when its quote is in the paper, or when it empties an answer whose own quote is not. If that call fails, the drafts are sent with an `error` that is not fatal |
| `small` | Small model | 1 | Reads the whole paper and drafts one DOME area (Data, Optimisation, Model, Evaluation) at a time, two at a time, and sends each area's answers as they come. No end check |
| `short-context` | Short context | 3 | After the method of the DOME Copilot paper (decision 0010). Cuts the text into passages and indexes them with an embedding model. During `indexing` no passage leaves the service except to the embedding model. One call writes a short card of the paper's own task, model, data and evaluation, which is also the machine learning check. Each of the 21 fields then gets the closest passages that fit, best first and at most 8, with the card, in one call, with `progress` after each. No end check and no `reviewing` stage: on AI4EOSC it emptied right answers (study of December 2026). AI4EOSC takes one run at a time; a run that waits says so in a `stage` event of `reading` every 15 seconds. Passages, vectors and the card are kept only in memory and never sent to `registry-ws` |

Every mode first checks that the paper uses machine learning, and the large model mode also turns away reviews and editorials. Answers are Markdown lists with a bold label for each item, and each carries a quote that the service looks for in the paper. A blank reply from the model is read as a busy provider and asked again after 30, 45 and 60 seconds. A field or area that fails never ends the run. Decision 0011 lists these fixes.

A details run reads the whole paper one area at a time with the words of the small model mode, whatever mode answers use. `promptVersion` in `started` names the mode and the version of its prompts.

## Second step: details

`request` gains `task`: `answers` (default) or `details`. A `details` run skips nothing else: same limits, gate, quote check and cost cap. It sends `detail` events in place of `answer` events:

| `type` | Fields |
|---|---|
| `detail` | `path`, `key`, `value` (typed as in `schema/details`), `quote` or null, `page` or null, `document`, `quoteVerified` |

A detail that the paper does not report is left out, except `yes_no`, which sends `not_reported`. `registry-ws` adds `proof`. `POST /copilot/runs` gains the form field `task`. `runs/latest` returns the newest run of any task, with `task`, `promptVersion` and, for a details run, `details` in place of `answers`.
