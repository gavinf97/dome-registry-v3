# API outline

The agreed interface between `registry-ws` and `registry-ui`. `npm run openapi` writes a full description at a release. All paths start with `/api`. JSON only, except where stated. Dates are ISO strings. Ids are strings.

Errors: `{ statusCode, message, error? }`. `message` is a sentence a person can read. 409 on a stale save also carries `{ current: { rev, updatedAt, updatedByName } }`.

Cookie `registry_session` is httpOnly. Every write with a cookie needs header `X-CSRF-Token` and a matching `Origin`. The token comes from `GET /auth/me`.

## Types

```ts
type RevisionState = 'draft'|'submitted'|'published'|'rejected'|'superseded';   // stored 'changes_requested' is read as 'draft'
type PublicStatus = 'draft'|'submitted'|'published'|'rejected'|'removed';       // shown as Draft, Awaiting review, Released, Declined, Removed
type Authorship = 'ai'|'human';
interface Flag { kind: 'retracted'|'concern'|'other'; at: string; reason: string; role: string; by?: Person }
interface Removal { at: string; reason: string; role: string; by?: Person }
interface Tombstone { id: string; publication?: Publication; removed: Removal }   // a purged entry may have no publication
interface Person { id: string; name: string; orcid?: string }          // public name, or "A registered user"
interface JournalRef { id: string; name: string }
interface Publication { title; authors; journal; year; doi; pmid; pmcid: string; tags: string[] }
type Content = { dataset: Record<string,string>; optimization: ...; model: ...; evaluation: ... } // 21 fields
interface Score { version: number; total: number; max: 21; sections: Record<string,{done:number;skip:number}> }
interface Answer { source: 'manual'|'copilot'|'agent_skill'|'curator'|'v1_import'|'wizard'; accepted: boolean;
                   model?; host? /* of an own model */; promptVersion?; quote?; page?: number; quoteVerified?: boolean; edited?: boolean }
interface EntrySummary { id: string /* shortid */; title; authors; journal: string; journalRef?: JournalRef; year; doi;
                         score: Score; isAiGenerated: boolean|null; authorship: Authorship; flag?: Flag;
                         publishedAt; updatedAt; version: number; doiUrl?: string /* only for a DOI that can be followed */ }
interface VersionSummary { version: number; publishedAt; by?: Person; changeNote; score: Score; schemaVersion; hidden: boolean; hiddenReason?: string }
interface EntryDetail extends EntrySummary { status: PublicStatus; publication: Publication; content: Content;
                       unreported: string[] /* paths the score does not count */; provenance: Record<string, Answer>; versions: VersionSummary[];
                       schemaVersion; owner?: Person; importedFromV1: boolean; can: Record<string, boolean> }
interface WorkingCopy { id; rev: number; state: RevisionState; publication; content; provenance; score; changeNote; journalRef?: JournalRef;
                        journalSource; duplicates: Duplicate[]; publishedVersion?: number; problems: {path;message}[]; can: Record<string,boolean>;
                        messages: Message[]; returned?: { at; from: Person; text } /* a reviewer sent it back to draft */ }
interface Message { id; at; from: Person; audience: 'reviewers'|'owner'; text }
interface Duplicate { id; title; relation: 'own'|'claimable'|'other' /* edit it, claim it now, or ask an admin for it. Decision 0009 */ }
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
| `GET /entries?q&journal&year&yearFrom&yearTo&authorship=ai|human&minScore&sort=relevance|newest|oldest|score_high|score_low|title&skip&limit` (limit up to 100, `q` up to 300 characters) | `Page<EntrySummary & { matchedIn?: "answers" }> & { search?: { also: string[] }, facets: { journals: {id,name,count}[], years: {year,count}[], authorship: {ai,human}, yearRange: {from,to} | null } }`. `years` and `authorship` are counted without their own filter. `yearRange` covers every published entry. The default sort is `relevance` with `q` and `newest` without. `also` lists the other spellings searched, and `matchedIn` marks an entry whose title, authors and journal do not hold all the words |
| `GET /entries/:id` | `EntryDetail`. 410 `{ tombstone: Tombstone }` when removed or purged |
| `GET /entries/:id/versions/:n` | `EntryDetail` for that version. 410 `{ hiddenReason }` when hidden |
| `GET /entries/:id/compare?from&to` | `{ from: VersionSummary, to: VersionSummary, fields: { path, before, after, changed }[] }` |
| `GET /entries/:id/trail` | `TrailEvent[]`, public events only, plus `{ intact: boolean }` as `{ events, intact }` |
| `GET /entries/:id/observatory` | `{ paper: { url, classification: positive\|negative\|undetermined, domain?, fields, topics, learning, modelFamilies, modelTypes, modelUse } \| null }` from DOME Observatory, kept for a day. 503 when it does not answer |
| `GET /entries/:id/schema.json` | The DOME schema v1.0.0 document |
| `GET /entries/:id/jsonld` | schema.org and Bioschemas JSON-LD. For a removed entry the publication and the notice, with no answers |
| `GET /stats` | `{ entries, journals, byYear: {year,count}[], byScore: {score,count}[], bySection: {section, meanDone, fields: {field, reportedShare}[]}[], meanScore, authorship: {ai,human}, authorshipByYear: {year,ai,human}[], meanByYear: {year,mean,entries}[], topJournals: {id,name,entries,meanScore,usesRegistry}[] (20), generated }` |
| `GET /journals?q&limit&skip` | `{ id, name, abbreviation?, issns, kind, active, entries, usesRegistry, observatoryName? }[]`, best match first. Journals that use the Registry come first when `q` is empty. |
| `GET /journals/:id/stats` | `{ entries, meanScore, authorship: {ai,human}, byYear: {year,ai,human}[], bySection: as in /stats, generated }`. 404 when there is no such journal |
| `GET /journals/:id` | One of the above with `curators: Person[]` (only people who show their name) |

## Login and account

| Route | Notes |
|---|---|
| `GET /auth/providers` | `{ id, label }[]` |
| `GET /auth/login/:provider?returnTo=/path` | 302 to the provider. `returnTo` is a local path only |
| `GET /auth/callback/:provider` | 302 to `returnTo` |
| `POST /auth/logout` | 204 |
| `GET /auth/me` | `{ account: null }` or `{ account: { id, name, showName, orcid?, email?, emailConfirmed, alerts, identities: {provider, linkedAt, issuer, subject}[] (the person's own), isAdmin, curatorOf: JournalRef[] }, csrfToken }` |
| `PATCH /account` | `{ name?, showName?, alerts?, email? }`. A new email sends a confirmation link |
| `POST /account/confirm-email` | `{ token }` |
| `GET /auth/link/:provider` | Adds a login to the signed-in account |
| `GET /account/claims` | Ownerless entries, not locked, whose old owner ORCID equals the verified ORCID or whose `publication.authorOrcids` holds it. Decision 0009 |
| `POST /account/claims` | `{ ids: string[] }` |
| `GET /account/claims/requests` | The person's own requests: `{ id, entry: {id, title}, state: 'open'|'approved'|'declined', createdAt, decidedAt?, reason? }[]` (50) |
| `POST /account/claims/requests` `{ entryId, message? }` | Asks an admin for a released entry. 404 when not released, 409 for your own, one you can claim, or a second open request |
| `GET, POST /account/tokens`, `DELETE /account/tokens/:id` | `{ id, name, expiresAt, lastUsedAt }`. POST `{ name, days }` (1 to 90) returns `{ token }` once |
| `GET /account/export` | JSON download of the person's own data |
| `DELETE /account` | Removes personal data. Entries stay |

## Writing an entry

| Route | Notes |
|---|---|
| `POST /resolve` `{ identifier }` | DOI, PMID, PMCID or URL. `{ publication, journalRef?, journalStatus: 'resolved'|'preprint'|'unlisted'|'none', openAccess, licence?, fullText: boolean, duplicates: Duplicate[] }` |
| `POST /entries` `{ identifier?, publication? }` | `WorkingCopy`. The server sets the journal from the identifier |
| `GET /my/entries?state&skip&limit` | `Page<EntrySummary & { status, rev, owned: true }>` |
| `GET /entries/:id/working` | `WorkingCopy`. Opens one from the published version on first save, not on read |
| `PATCH /entries/:id/working` | `{ rev, publication?, answers?: { path, value, source?: 'manual'|'copilot'|'agent_skill', accepted?: boolean, runId?, quote?, page?, proof? }[], changeNote? }`. Returns `WorkingCopy`. 409 when stale |
| `POST /entries/:id/submit` `{ rev, changeNote, submitterIsAuthor?: boolean }` | 422 `{ problems }` when a rule fails. Refused while any drafted answer is not accepted. Stores `possibleDuplicateOf` and `submitterIsAuthor` on the submitted revision, for reviewers only |
| `POST /entries/:id/unsubmit` `{ rev }` | Back to draft. Reviewers are told |
| `DELETE /entries/:id/working` `{ rev }` | Discards the working copy. An entry never published disappears from lists |
| `POST /entries/:id/removal-request` `{ reason }` | The owner asks for a released entry to be flagged or removed |
| `POST /journal-requests` `{ name, issn?, url?, entryId? }` | |

## Review and admin

| Route | Notes |
|---|---|
| `GET /queue?journal&state&ai&duplicate&assigned=me|none&q&sort&skip&limit` | `Page<QueueItem>`; QueueItem = EntrySummary + `{ status, submittedAt, waitingDays, submitter: Person, assignedTo?: Person, duplicates: number, duplicateOf: {id}[], possibleDuplicate: boolean, submitterIsAuthor?: boolean, aiAnswers: number, removalRequested?: {reason}, flag?: Flag }`. `duplicate=true` matches a shared identifier or the mark stored when sent |
| `GET /reviewing/:id` | `{ working: WorkingCopy, published?: EntryDetail, diff: { path, before, after, changed }[], notes: Message[], trail: TrailEvent[], duplicateMark?: { submitterIsAuthor }, can }`. Full trail for reviewers |
| `POST /reviewing/:id/approve` `{ rev, note? }` | Publishes the next version |
| `POST /reviewing/:id/return` `{ rev, message }` | Back to draft, with a message for the author |
| `POST /reviewing/:id/reject` `{ rev, message }` | |
| `PATCH /reviewing/:id/correct` `{ rev, publication?, answers?, reason }` | Reason required. Owner told |
| `POST /reviewing/:id/flag` `{ kind, reason }`, `POST /reviewing/:id/unflag` `{ reason }` | Admins and curators of the journal. The entry and its answers stay |
| `POST /reviewing/:id/remove` `{ reason }`, `POST /reviewing/:id/restore` `{ reason }` | Admins. The answers leave public view and the metadata stays |
| `POST /reviewing/:id/versions/:n/hide` `{ reason }`, `POST .../unhide` `{ reason }` | |
| `POST /reviewing/:id/versions/:n/restore` `{ reason }` | New working copy from that version |
| `POST /reviewing/:id/notes` `{ audience, text }` | |
| `POST /admin/entries/:id/lock` `{ locked, reason }`, `/transfer` `{ accountId, reason }`, `/journal` `{ journalId: string|null, reason }`, `/assign` `{ accountId: string|null }`, `/purge` `{ confirm: shortid, reason }` | Admin |
| `POST /admin/entries/assign` `{ ids, accountId }` | Bulk |
| `GET /admin/overview` | `{ entries: {draft,submitted,rejected,published,removed,flagged}, oldestWaitingDays: number|null, removalRequests, openJournalRequests, openClaimRequests, accounts, newAccounts30d, suspended, admins, curators, activity: (TrailEvent & {stream, entry?})[] (10), copilot: {runsToday, runs30d, failed30d, spentTodayUsd, capUsd}, mail: {waiting, failed, blocked, lastSentAt: string|null, mode}, generated }` |
| `GET /admin/entries?q&state&journal&owner&flagged&sort&skip&limit` | `Page<QueueItem> & { counts }`. Every entry |
| `GET /admin/accounts/:id` | `{ account: AdminAccount, logins: {provider, issuer, subject, linkedAt, valid}[], grants: (Grant & {journal: JournalRef})[], entries: MyEntry[] (50), activity: (TrailEvent & {stream, entry?})[] (20) }`. `curatorOf` lists only journals whose team is started |
| `GET /admin/accounts?q&role=admin|curator&provider&suspended&sort=name|newest|last_login&skip&limit`, items gain `isAdmin`, `curatorOf: JournalRef[]`, `entries: number`. `PATCH /admin/accounts/:id` `{ suspended, reason }` | |
| `GET /admin/journals?q&active`, `PATCH /admin/journals/:id` `{ active?, alertMailbox? }`, `POST /admin/journals` `{ name, issns, kind }` | |
| `GET /admin/journals/:id/grants`, `POST` `{ accountId, endsAt? }`, `DELETE /admin/grants/:id` `{ reason }` | |
| `GET /admin/journal-requests`, `PATCH /admin/journal-requests/:id` `{ state, journalId? }` | |
| `GET /admin/claim-requests?state&skip&limit`, `PATCH /admin/claim-requests/:id` `{ state: 'approved'|'declined', reason? }` | `claim.review`, admins only. Items: `{ id, state, createdAt, message, decidedAt?, decidedBy?, reason?, requester: {id, name, orcid: string|null}, entry: {id, title, authors, owner: Person|null, locked, removed}|null, hints: {nameInAuthors, orcidInAuthors, orcidIsV1Owner} }`. Approve uses the transfer. Decline needs a reason |
| `GET /admin/audit?stream&actor&action&from&to&skip&limit` | `Page<TrailEvent & { stream, intact }>` |

## Copilot

| Route | Notes |
|---|---|
| `GET /copilot/options` | `{ builtins: { id: 'deepseek'|'ai4eosc', provider, model, company, country, disclosure: string[], consentVersion, runsLeftToday, runsPerDay, available, reason? }[], ownModel: { presets: { id, label, baseUrl, keyUrl, modelsUrl, main?, models? }[], customHosts: boolean, disclosure: string[] }, maxPdfMb }` |
| `POST /copilot/runs` | multipart: `entryId`, `choice` = `deepseek|ai4eosc|own` (`default` is read as `deepseek`), `baseUrl?` and `model?` (both needed with `own`), `mode?` = `large|small` (only with `own` and for answers: `large` drafts all answers together and checks them, `small` drafts one area at a time), `pipeline?` = `1|2` (the old name of mode, `1` is small and `2` is large; a mode and a number that disagree get a 400), `consentVersion`, `pdf` (one or more), `useOpenFullText?`. Header `X-Model-Key` for an own key. Responds `application/x-ndjson`. See `copilot-events.md` |
| `GET /copilot/runs/latest?entryId` | `{ run: null }` or `{ run: { runId, state, model, host?, promptVersion?, startedAt, finishedAt?, expiresAt?, answers: [{ path, value, quote, page, document, quoteVerified, proof }] } }`. Own runs only |
| `GET /copilot/modes` | `{ modes: [{ id, label, version }] }`: the modes of the Copilot service with the semantic version of their prompts, such as `{ id: 'large', label: 'Large model', version: '1.0.0' }`. No sign-in. Empty when Copilot is not available |
| `POST /copilot/runs/cancel` | 204. Stops the person's run. Closing the page does not stop it |

`builtins` is in a fixed order. Each built-in model has its own `runsPerDay` for each person, counted apart. The daily spending cap applies only to a model with a price. `customHosts` is false when the relay is not running. Then only the hosts of the presets can be used.

## Old routes kept

`GET /review?...`, `/review/:shortid`, `/review/total`, `/review/totalpub`, `/review/latest`, `/review/pmid/:pmid`, `/markup/:shortid`. Read only, published entries only, old shapes. Reviewer routes live under `/reviewing` so they never meet these.
