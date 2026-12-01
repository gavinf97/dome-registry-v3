# API outline

The agreed interface between `registry-ws` and `registry-ui`. `openapi.json` is generated from the code and replaces this file once every route exists. All paths start with `/api`. JSON only, except where stated. Dates are ISO strings. Ids are strings.

Errors: `{ statusCode, message, error? }`. `message` is a sentence a person can read. 409 on a stale save also carries `{ current: { rev, updatedAt, updatedByName } }`.

Cookie `registry_session` is httpOnly. Every write with a cookie needs header `X-CSRF-Token` and a matching `Origin`. The token comes from `GET /auth/me`.

## Types

```ts
type RevisionState = 'draft'|'submitted'|'changes_requested'|'published'|'rejected'|'superseded';
type PublicStatus = 'draft'|'submitted'|'changes_requested'|'published'|'rejected'|'withdrawn';
interface Person { id: string; name: string; orcid?: string }          // public name, or "A registered user"
interface JournalRef { id: string; name: string }
interface Publication { title; authors; journal; year; doi; pmid; pmcid: string; tags: string[] }
type Content = { dataset: Record<string,string>; optimization: ...; model: ...; evaluation: ... } // 21 fields
interface Score { version: number; total: number; max: 21; sections: Record<string,{done:number;skip:number}> }
interface Answer { source: 'manual'|'copilot'|'agent_skill'|'curator'|'v1_import'|'wizard'; accepted: boolean;
                   model?; promptVersion?; quote?; page?: number; quoteVerified?: boolean; edited?: boolean }
interface EntrySummary { id: string /* shortid */; title; authors; journal: string; journalRef?: JournalRef; year; doi;
                         score: Score; isAiGenerated: boolean|null; publishedAt; updatedAt; version: number }
interface VersionSummary { version: number; publishedAt; by?: Person; changeNote; score: Score; schemaVersion; hidden: boolean; hiddenReason?: string }
interface EntryDetail extends EntrySummary { status: PublicStatus; publication: Publication; content: Content;
                       provenance: Record<string, Answer>; versions: VersionSummary[]; withdrawn?: { at; reason };
                       schemaVersion; owner?: Person; importedFromV1: boolean; can: Record<string, boolean> }
interface WorkingCopy { id; rev: number; state: RevisionState; publication; content; provenance; score; changeNote; journalRef?: JournalRef;
                        journalSource; duplicates: {id;title}[]; publishedVersion?: number; problems: {path;message}[]; can: Record<string,boolean>;
                        messages: Message[] }
interface Message { id; at; from: Person; audience: 'reviewers'|'owner'; text }
interface TrailEvent { seq; at; actor: Person|null; role; action; version?; changedFields: string[]; reason?; scoreBefore?; scoreAfter?; detail? }
interface Page<T> { items: T[]; total: number; skip: number; limit: number }
```

## Optional details

Defined in `schema/details`. A detail is named `<path>#<key>`, such as `dataset/availability#links`.

```ts
type DetailValue = 'yes'|'no'|'not_reported'|'not_applicable' | number | string | string[];
type Details = Record<string /* path */, Record<string /* key */, DetailValue>>;   // only what is filled
```

- `EntryDetail` and `WorkingCopy` gain `details: Details` and `detailsVersion: string`. `provenance` also holds keys of the form `path#key`.
- `PATCH /entries/:id/working` and `PATCH /reviewing/:id/correct` gain `details?: { path, key, value: DetailValue | null, source?, accepted?, runId?, quote?, page?, proof? }[]`. `null` clears.
- A wrong type, an unknown path or key, a bad link or licence gives 400 with `problems`.
- Drafted details must be accepted or cleared before submission, like answers.
- `compare` and the review `diff` list details too, with the value as text. `changedFields` uses `path#key`.
- Score, legacy routes and `schema.json` never change because of details.
- `GET /details/schema` returns the current definition. `GET /entries/:id/details.json` returns `{ entry, version, detailsVersion, details }`.

## Public

| Route | Returns |
|---|---|
| `GET /entries?q&journal&year&yearFrom&yearTo&authorship=ai|human|unknown&minScore&sort=newest|score|title&skip&limit` (limit up to 100) | `Page<EntrySummary> & { facets: { journals: {id,name,count}[], years: {year,count}[], authorship: {ai,human,unknown}, yearRange: {from,to} | null } }`. `years` and `authorship` are counted without their own filter. `yearRange` covers every published entry |
| `GET /entries/:id` | `EntryDetail`. 410 with tombstone when purged |
| `GET /entries/:id/versions/:n` | `EntryDetail` for that version. 410 `{ hiddenReason }` when hidden |
| `GET /entries/:id/compare?from&to` | `{ from: VersionSummary, to: VersionSummary, fields: { path, before, after, changed }[] }` |
| `GET /entries/:id/trail` | `TrailEvent[]`, public events only, plus `{ intact: boolean }` as `{ events, intact }` |
| `GET /entries/:id/schema.json` | The DOME schema v1.0.0 document |
| `GET /entries/:id/jsonld` | schema.org and Bioschemas JSON-LD |
| `GET /stats` | `{ entries, journals, byYear: {year,count}[], byScore: {score,count}[], bySection: {section, meanDone, fields: {field, reportedShare}[]}[] , generated }` |
| `GET /journals?q&limit` | `{ id, name, abbreviation?, issns, kind, active, entries }[]`, best match first |
| `GET /journals/:id` | One of the above with `curators: Person[]` (only people who show their name) |

## Login and account

| Route | Notes |
|---|---|
| `GET /auth/providers` | `{ id, label }[]` |
| `GET /auth/login/:provider?returnTo=/path` | 302 to the provider. `returnTo` is a local path only |
| `GET /auth/callback/:provider` | 302 to `returnTo` |
| `POST /auth/logout` | 204 |
| `GET /auth/me` | `{ account: null }` or `{ account: { id, name, showName, orcid?, email?, emailConfirmed, alerts, identities: {provider, linkedAt}[], isAdmin, curatorOf: JournalRef[] }, csrfToken }` |
| `PATCH /account` | `{ name?, showName?, alerts?, email? }`. A new email sends a confirmation link |
| `POST /account/confirm-email` | `{ token }` |
| `GET /auth/link/:provider` | Adds a login to the signed-in account |
| `GET /account/claims` | Imported entries whose old owner ORCID equals the verified ORCID |
| `POST /account/claims` | `{ ids: string[] }` |
| `GET, POST /account/tokens`, `DELETE /account/tokens/:id` | `{ id, name, expiresAt, lastUsedAt }`. POST `{ name, days }` (1 to 90) returns `{ token }` once |
| `GET /account/export` | JSON download of the person's own data |
| `DELETE /account` | Removes personal data. Entries stay |

## Writing an entry

| Route | Notes |
|---|---|
| `POST /resolve` `{ identifier }` | DOI, PMID, PMCID or URL. `{ publication, journalRef?, journalStatus: 'resolved'|'preprint'|'unlisted'|'none', openAccess, licence?, fullText: boolean, duplicates: {id,title}[] }` |
| `POST /entries` `{ identifier?, publication? }` | `WorkingCopy`. The server sets the journal from the identifier |
| `GET /my/entries?state&skip&limit` | `Page<EntrySummary & { status, rev, owned: true }>` |
| `GET /entries/:id/working` | `WorkingCopy`. Opens one from the published version on first save, not on read |
| `PATCH /entries/:id/working` | `{ rev, publication?, answers?: { path, value, source?: 'manual'|'copilot'|'agent_skill', accepted?: boolean, runId?, quote?, page?, proof? }[], changeNote? }`. Returns `WorkingCopy`. 409 when stale |
| `POST /entries/:id/submit` `{ rev, changeNote }` | 422 `{ problems }` when a rule fails. Refused while any drafted answer is not accepted |
| `POST /entries/:id/unsubmit` `{ rev }` | Back to draft |
| `DELETE /entries/:id/working` `{ rev }` | Discards the working copy. An entry never published disappears from lists |
| `POST /entries/:id/withdrawal-request` `{ reason }` | |
| `POST /journal-requests` `{ name, issn?, url?, entryId? }` | |

## Review and admin

| Route | Notes |
|---|---|
| `GET /queue?journal&state&ai&duplicate&assigned=me|none&q&sort&skip&limit` | `Page<QueueItem>`; QueueItem = EntrySummary + `{ status, submittedAt, waitingDays, submitter: Person, assignedTo?: Person, duplicates: number, aiAnswers: number, withdrawalRequested?: {reason} }` |
| `GET /reviewing/:id` | `{ working: WorkingCopy, published?: EntryDetail, diff: { path, before, after, changed }[], notes: Message[], trail: TrailEvent[], can }`. Full trail for reviewers |
| `POST /reviewing/:id/approve` `{ rev, note? }` | Publishes the next version |
| `POST /reviewing/:id/request-changes` `{ rev, message }` | |
| `POST /reviewing/:id/reject` `{ rev, message }` | |
| `PATCH /reviewing/:id/correct` `{ rev, publication?, answers?, reason }` | Reason required. Owner told |
| `POST /reviewing/:id/withdraw` `{ reason }`, `POST /reviewing/:id/reinstate` `{ reason }` | |
| `POST /reviewing/:id/versions/:n/hide` `{ reason }`, `POST .../unhide` `{ reason }` | |
| `POST /reviewing/:id/versions/:n/restore` `{ reason }` | New working copy from that version |
| `POST /reviewing/:id/notes` `{ audience, text }` | |
| `POST /admin/entries/:id/lock` `{ locked, reason }`, `/transfer` `{ accountId, reason }`, `/journal` `{ journalId: string|null, reason }`, `/assign` `{ accountId: string|null }`, `/purge` `{ confirm: shortid, reason }` | Admin |
| `POST /admin/entries/assign` `{ ids, accountId }` | Bulk |
| `GET /admin/accounts?q&skip&limit`, `PATCH /admin/accounts/:id` `{ suspended, reason }` | |
| `GET /admin/journals?q&active`, `PATCH /admin/journals/:id` `{ active?, alertMailbox? }`, `POST /admin/journals` `{ name, issns, kind }` | |
| `GET /admin/journals/:id/grants`, `POST` `{ accountId, endsAt? }`, `DELETE /admin/grants/:id` `{ reason }` | |
| `GET /admin/journal-requests`, `PATCH /admin/journal-requests/:id` `{ state, journalId? }` | |
| `GET /admin/audit?stream&actor&action&skip&limit` | `Page<TrailEvent & { stream, intact }>` |

## Copilot

| Route | Notes |
|---|---|
| `GET /copilot/options` | `{ default: { provider, model, company, country, disclosure: string[], consentVersion, runsLeftToday, runsPerDay, available, reason? }, ownKey: { id, label, keyUrl, modelsUrl }[], maxPdfMb }` |
| `POST /copilot/runs` | multipart: `entryId`, `choice` = `default|<ownKey id>`, `model?` (needed with an own key), `consentVersion`, `pdf` (one or more), `useOpenFullText?`. Header `X-Model-Key` for an own key. Responds `application/x-ndjson`. See `copilot-events.md` |

| `GET /copilot/runs/latest?entryId` | `{ run: null }` or `{ run: { runId, state, model, startedAt, finishedAt?, expiresAt?, answers: [{ path, value, quote, page, document, quoteVerified, proof }] } }`. Own runs only |
| `POST /copilot/runs/cancel` | 204. Stops the person's run. Closing the page does not stop it |

## Old routes kept

`GET /review?...`, `/review/:shortid`, `/review/total`, `/review/totalpub`, `/review/latest`, `/review/pmid/:pmid`, `/markup/:shortid`. Read only, published entries only, old shapes. Reviewer routes live under `/reviewing` so they never meet these.
