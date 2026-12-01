# Tools

Commands run by a maintainer. Services never import them.

- `clone/` copies the live Registry database into `dome_observatory_test_registry`, byte for byte.
- `migrate/` turns that copy into the v3 collections `entries`, `revisions` and `audit_events`.
- `archive/` exports the public entries and keeps the copy on Zenodo up to date. It opens no database.

All are dry run by default. All need the maintainer's approval in the current conversation before they write to another machine, and the first two before they read from one. Follow the skills `db-clone`, `db-migrate` and `zenodo-archive`, which hold the steps and the stops.

## Set up

```
cd tools
npm ci
```

Put each server address in its own file with mode 600, outside the repository. The address names one host and has no database in it. Nothing accepts an address on the command line.

```
umask 077
printf 'mongodb://127.0.0.1:27155' > ~/dome-source.uri
```

## Copy

```
npm run clone -- --source-uri-file <file> --target-uri-file <file> --source-db dome_registry_v3_dev
```

Add `--confirm` to copy. The command then asks a person to type the target name in a terminal.

| Guard | Where |
|---|---|
| Two source names, one target name, compared exactly | `clone/names.ts` |
| The source can only list, count and find. Its client never leaves the file | `clone/source.ts` |
| The target can only create and insert | `clone/target.ts` |
| A command outside the list ends the process before it is sent | `clone/tripwire.ts` |
| Addresses come from private files. Another machine needs `--remote-approved` | `clone/uri-file.ts` |
| The target must have no collections. Checked twice, and `create` fails on a second run | `clone/run.ts` |

Documents travel as the bytes the server returned. The command hashes every document before the copy, during it, on the target, and on the source again at the end.

| Exit code | Meaning |
|---|---|
| 0 | Dry run finished, or the copy is verified |
| 1 | Refused or failed |
| 2 | An argument was wrong |
| 3 | Documents verified. Some indexes were not made again |
| 4 | The source changed during the run. Do not use the copy |
| 5 | The target differs from the source. Do not use the copy |
| 86 | A command outside the list was stopped. Tell the maintainer |
| 130 | Interrupted |

There is no resume and no cleanup. A target with part of a copy stays as it is until the maintainer decides.

Views, capped collections, collections with other options and system collections stop the copy. `system.profile` is left out. An index that removes documents after a time is reported and not made.

## Migrate

```
npm run migrate -- run --uri-file <file>
npm run migrate -- run --uri-file <file> --signing-key-file <file> --journals <file> --confirm
npm run migrate -- verify --uri-file <file> --signing-key-file <file>
```

The signing key is the one the API uses on that database. It seals the audit events. The API's indexes must exist first.

- The command reads `reviews` and the ids and ORCIDs in `users`. It ignores `reviews-new`.
- `run` can only insert, and only into its three collections. It never updates or deletes.
- `remove` takes out the imported copies of drafts and of the entries in the `--exclude` list, but only when nobody has worked on them. It saves them to `reports/` first. The raw copy is never written to.
- It makes no accounts. The only thing kept about a person is the ORCID of the owner, in `legacy.ownerOrcid`.
- Short ids and uuids stay as they are. A record with a missing or shared id is reported and left out.
- A public review becomes version 1. Any other review is left out.
- `migrate/left-out.json` lists published entries that are left out because their PMID belongs to another paper.
- Running it again changes nothing. An entry that exists is never written to, even if its source changed. The report lists those.
- A run that stopped half way is completed by running it again.
- Answers keep their text exactly. Other types become text and are reported. Keys that v3 has no place for are reported and stay in the raw copy.
- `publication` keeps the identifiers as v1 stored them. The normalised forms are in `entry.normalised`.
- `legacy.score` is the score v1 stored. `legacy.listScore` is the ratio its list showed, which also counts the publication section.
- The dry run writes a journal lookup file to `reports/`. The journal mapping is made from it: a JSON object of short id to journal id.

Exit code 3 means it finished and some records need a decision. The report lists them.

## Archive

```
npm run archive -- export
npm run archive -- status
npm run archive -- draft
npm run archive -- draft --confirm
npm run archive -- publish --draft <number> --confirm
npm run archive -- refresh-site
```

`export` reads the public API and writes JSON, JSON Lines, CSV, a README and a manifest to `reports/archive`. `status` and `refresh-site` read the public record without a token. `refresh-site` writes `registry-ui/public/archive.json`, which the Download page shows.

| Guard | Where |
|---|---|
| Only the one Registry origin, `zenodo.org` and `sandbox.zenodo.org`. Other redirects are refused | `archive/net.ts` |
| Only concept 18301460, checked on every answer, before and after a new version | `archive/zenodo.ts` |
| The token comes from a mode 600 file and is only sent in a header | `archive/token.ts`, `archive/net.ts` |
| Two readings of the list must agree, and each entry must follow the schema | `archive/export.ts` |
| A changed export file is never sent | `archive/manifest.ts` |
| An open draft stops the command. Only a draft it made is discarded after a failure | `archive/draft.ts` |
| A person types the number of the draft in a terminal, and no option takes its place | `archive/confirm.ts` |
| Invented entries and fewer entries than before are refused | `archive/draft.ts` |

- The content hash does not depend on the order or the day, so a copy with no changes makes no version without `--force`.
- The name of the person who set a flag is left out. The authors of the paper are the only people in the files.
- A write to Zenodo is never repeated, because it may have worked although its answer was lost.

| Exit code | Meaning |
|---|---|
| 0 | Done, or nothing to do |
| 1 | Refused or failed |
| 2 | An argument was wrong |
| 3 | Published, but Zenodo does not show it yet. Run `refresh-site` later |
| 130 | Interrupted |

## Reports

Reports go to `reports/`, which git ignores. Copy reports hold counts and hashes. Migration reports also hold short ids, DOIs, key names and journal names. Neither holds a person's name, an email address, an ORCID or an answer. Archive exports hold the public entries.

## Tests

```
npm run typecheck
npm test
```

`npm run test:archive` runs against stand-ins on this machine and needs no database. The other tests need two throwaway MongoDB 4.2 servers on this machine, on ports 27155 and 27165. Change them with `REGISTRY_TOOLS_SOURCE_PORT` and `REGISTRY_TOOLS_TARGET_PORT`, within 27100 to 27199. They empty `dome_registry_v3_dev` and `dome_observatory_test_registry` on those two servers.

The migration reads the score rule, the field list and the signing helper from `registry-ws/src`. It holds its own copy of the audit seal and the schema projection, and tests compare them with `registry-ws`. Set `REGISTRY_WS_DIR` to compare with another checkout.

The driver is pinned to 6.20.0 because `clone/target.ts` uses an internal class to send raw bytes. Run the tests before changing it.
