# AGENTS.md

Read this before changing anything. It holds for people and for coding agents. If it disagrees with the code, trust the code and fix this file.

## What this is

DOME Registry v3. A public database of reports on machine learning methods in biology, written against DOME schema v1.0.0. It replaces the v1 Registry, which is still live and is a separate project.

| Folder | What it does | Rules |
|---|---|---|
| `registry-ws` | NestJS API. The only service that talks to the database | `registry-ws/AGENTS.md` |
| `registry-ui` | Angular site served by nginx. Calls `/api` on the same origin | `registry-ui/AGENTS.md` |
| `registry-copilot` | Python service that drafts answers from a paper | `registry-copilot/AGENTS.md` |
| `schema` | Pinned copy of DOME schema v1.0.0. The only copy in the project | `schema/README.md` |
| `contracts` | API outline and the Copilot event format. The interface between services | Lead only |
| `tools` | Database copy and migration. Never imported by a service | `tools/README.md` |

The services share no code package. A type needed on both sides is written on both sides and checked against the contract.

## Safety rules

These have no exceptions without a written instruction from the maintainer for that one action.

1. **v1 is look only.** Never push, branch, open an issue or pull request, or make any write call on `BioComputingUP/dome-registry`.
2. **Two databases only.** Code may open `dome_registry_v3_dev` and `dome_observatory_test_registry`. The list lives in `registry-ws/src/database/database-name.ts` and in `tools/`. Never add `dome` or `dome_observatory`. One exception, approved on 30 November 2026: `tools/clone` may read `dome` through its read-only source, and may never write to it.
3. **No connection to the lab database host** until the maintainer has opened the VPN and approved that step in the current conversation.
4. **No secrets in git or in output.** Do not print `.env` files or anything in `secrets/`. Do not run `docker compose config` or `docker inspect` on running services, because both print secrets.
5. **No personal data in git.** Tests use invented people and `example.org` addresses. Database reports go in `reports/`, which is ignored.
6. **Never drop or replace a collection.** Scripts that write are dry run by default and need a typed confirmation. One exception, allowed by the maintainer on 30 November 2026: after a yes in the current conversation, an agent may confirm `tools/migrate` writes to `dome_observatory_test_registry` with `--approved-database`. It must do a dry run first and show the counts. Nothing else on the server may be touched.
7. **Paid model calls need approval** for anything larger than a single test paper.
8. **CI never deploys.**

9. **The site runs on the real test copy.** Automated browser tests and anything that makes invented entries run only with `docker-compose-throwaway.yml`. Never run them against `dome_observatory_test_registry`.

## Security model

The lab database has no login and shares its host with other services. Anyone on the network could edit a row, so the API never trusts a row for authority.

- Admins are listed in server config by issuer and subject. The database cannot create one.
- Journal grants, linked logins, sessions and API tokens carry an HMAC made with a server key. A row with a bad HMAC is ignored and logged.
- Audit events are hash chained for each entry.
- The Copilot container sits on an internal network. Its only way out is the egress proxy, which allows named providers on port 443.
- A model address that a person types is called by `model-relay`, which reads no PDF and has a proxy of its own. The API signs which host a run may call, so Copilot cannot choose one. HTTPS on port 443 only, no addresses in numbers, no private, lab or university ranges. Decision 0006.
- Accounts are matched by issuer and subject. Never by email.
- Every permission decision goes through `registry-ws/src/permissions`. Controllers do not check roles themselves.
- Request bodies are DTOs with unknown fields refused. Never spread a body into a document.

## Database rules

- The server is MongoDB 4.2, standalone. Keep Mongoose on 8.x. Driver 7 cannot connect. There are no transactions.
- `autoIndex` and `autoCreate` stay off. Indexes are created by `npm run indexes`.
- Write the revision first, then switch the pointer on the entry with a compare and set. A crash between the two leaves a harmless orphan.
- Store dates as dates and ids as ids. `toSchemaDocument()` makes the form that DOME schema v1.0.0 validates.
- Short ids never change. identifiers.org, EBI Search and published citations use them.

## Writing

`docs/writing/STYLE.md` applies to every word a person reads: pages, errors, emails, README files and commit messages. `npm run check:copy` enforces part of it. The main points: plain words, one line for each hint instead of several short sentences, British spelling, no em or en dashes, no emoji, no sales language.

## Design

`docs/design/DESIGN.md` is the visual standard, shared with dome-ml.org and the Observatory. Use the tokens. Do not add colours, fonts or icon sets.

## Working in parallel

One agent owns one folder at a time, in its own git worktree. Only the lead edits these files; others ask for the change in their report:

- `contracts/**`, root compose files, `.github/**`, `scripts/**`
- lock files and `package.json`
- `registry-ws/src/app.module.ts`, `registry-ws/src/main.ts`
- `registry-ui/src/app/app.routes.ts`

## Save often

The development computer crashes. Commit each small working step. `scripts/checkpoint.sh --loop` saves every worktree to `checkpoint/*` branches on GitHub every five minutes and changes nothing locally. To recover a lane: `git fetch origin` and `git diff HEAD origin/checkpoint/<branch>`. These branches are snapshots. Never merge one.

## Memory

The development computer has 15 GB of memory, and it has frozen when builds ran together. Run every build, test, lint, type check and browser through `scripts/heavy.sh`, which takes one at a time under a limit. Run tests with few workers: Jest `--runInBand`, Playwright `--workers=1`. Do not start the Docker stack or `ng serve` while other lanes work, and stop what you started.

## Skills and checks

Upkeep tasks are written as skills in `.claude/skills/<name>/SKILL.md`. Read the file and follow its steps when a task matches. Stop where a step says to ask.

| Skill | Use for |
|---|---|
| `add-field-or-page` | Adding or changing an API field, a detail or a page |
| `copilot-eval` | Measuring how well Copilot drafts answers against checked entries |
| `db-clone` | Copying a Registry database into the test database, after approval |
| `db-migrate` | Turning the raw copy into v3 entries and verifying it |
| `deploy` | Redeploying the OVHcloud preview, only when the maintainer says deploy |
| `journals-refresh` | Rebuilding and reviewing the fixed journal list |
| `live-check` | Health of the live preview sites: status, headers, CORS and certificate |
| `prompts-sync` | Changing a Copilot prompt and keeping both repositories and both sites in step |
| `release` | Preparing a version tag, without deploying |
| `run-local` | Starting, checking and stopping the local stack |
| `schema-sync` | Checking or updating the pinned DOME schema |
| `security-check` | Checking a change for security faults before merge |
| `ui-review` | Reviewing pages for design, reading flow and accessibility |
| `write-copy` | Writing or editing any text people read |
| `zenodo-archive` | Exporting the Registry and keeping its Zenodo copy up to date |

Two scripts do the same checks without an agent, and a person can run them by hand. Both read only.

- `scripts/prompts-check.sh` compares the Copilot prompts here with DOME Copilot: the files, the versions and the tags. `--remote` asks GitHub for the tags, and `--live` compares with the live Registry. `COPILOT_REPO` names the other repository.
- `scripts/live-check.sh` checks the two preview sites: status, redirect, headers, CORS and certificate. `REGISTRY_URL` and `COPILOT_URL` name the sites.

### Keep skills and checks current

A skill or check that describes an old flow is worse than none, because an agent will follow it. Any change that touches a flow below updates the matching skill or script in the same pull request, and says so in the report. If the other repository needs the same change, say so too.

| If you change | Update |
|---|---|
| `dome-ovh-deploy` (`deploy.sh`, `Caddyfile`, `compose.yaml`), site addresses, health routes | `deploy`, `live-check`, `scripts/live-check.sh` |
| Copilot prompt files, `version.json`, the versions tool, mode names, tag format, `/api/copilot/modes` | `prompts-sync`, `scripts/prompts-check.sh`, and `prompts-sync` in DOME Copilot |
| CORS, security headers, sign-in callback or search blocking | `live-check`, `scripts/live-check.sh`, `security-check` |
| `tools/clone`, `tools/migrate`, `tools/archive`, the schema pin, the journal list | `db-clone`, `db-migrate`, `zenodo-archive`, `schema-sync`, `journals-refresh` |
| Compose files, ports or local secrets | `run-local`, `README.md` |
| Adding, renaming or removing a skill | The table above, and `README.md` if it names it |

Run `scripts/prompts-check.sh` and `scripts/live-check.sh` after such a change. A script that now fails because the flow changed is fixed in the same change, never left failing.

Run `scripts/prompts-check.sh` after any change to Copilot, and both scripts after every deploy.

## Before you finish

1. Run lint, tests and build for each folder you changed.
2. Run `npm run check` at the root. It runs the copy, private data and schema checks.
3. Try the change in the running app. A passing test is not enough for a page.
4. If the change touches a flow that a skill or check script describes, update it, as "Keep skills and checks current" says.
5. Say what you did not test.

Commits are plain sentences in the imperative. No tool credits or co-author lines for AI tools.

## Mistakes already made

Each of these happened in v1, v2 or the Observatory.

| Mistake | Guard here |
|---|---|
| Request body spread into a document, so anyone could publish or change the owner | DTOs with unknown fields refused |
| Session cookie decoded without checking the signature | Server-side sessions with an HMAC |
| A public endpoint that created users with any role | Admins come from config only |
| Boot log printed the database password | Config is never logged |
| `findOneAndUpdate` skipped the save hook, so scores went stale | Score is computed in one function, called by the one write path |
| The same paper entered under two ids | Identifiers are normalised in one module and duplicates are reported |
| Journal grants dropped at login, so journal queues were always empty | Grants are read on every request and tested |
| User text passed to `$regex` | Text is escaped |
| A Docker network took the address of the lab database | Subnets are pinned |
| Rate limiter configured with no guard registered | A test checks for a 429 |
| Two score functions that disagreed | The API computes the score and the site displays it |
| Copilot text saved over a whole section | The server accepts named fields one at a time |
| mongorestore with a wrong namespace rule can write into the source | `tools/clone` has a read-only source type |
| Passing tests that never ran against MongoDB 4.2 | Tests run on 4.2 |
| A path rule in the secret scan hid a whole file, and the scan still passed | Exact fingerprints in `.gitleaksignore`. Plant a secret to prove a change to the scan |
| A Docker network kept its old settings after the file changed, so Copilot could still see the host | Run a full `up` after a network change and check from inside the container |
