---
name: zenodo-archive
description: Export the Registry and keep its copy on Zenodo up to date with tools/archive. Use for "archive to Zenodo", "update the Zenodo copy", "is the archive up to date", "refresh the download page archive". Makes a draft only after a yes, and only the maintainer publishes, in their own terminal.
---

# Archive to Zenodo

The record is concept 18301460. The token can also write other records of the same person, so the tool refuses any other record. A published version stays for good and has a DOI, so each STOP below is real. Approval covers one step, in this conversation.

Never open the token file, print a token, call Zenodo in another way, or imitate a terminal.

A copy each month is a good rhythm. Suggest one when the last version is older than that, or when someone asks whether the copy is up to date. GitHub cannot run this until the Registry has a public server, so a person starts it.

## 1. Check the site

`curl -s localhost:8180/api/health/ready` must say ready and name `dome_observatory_test_registry`. If it does not, use `run-local`. The tool refuses the development database, because its entries are invented.

## 2. Export

```
cd tools
npm run archive -- export
```

This only reads the public API and takes about five minutes. It ends with the number of entries and the folder in `reports/archive`.

- "Run it again": entries changed while it was reading. Run it again.
- "do not follow the schema": show the list to the maintainer. Use `--allow-invalid` only when they agree, and say that the manifest will list those entries.

## 3. Compare

```
npm run archive -- status
```

This reads Zenodo without a token. Tell the maintainer:

- the newest version on Zenodo, its date and its number of entries
- how many entries the export has, and how many are flagged
- what is new, changed and gone, with the titles

If nothing changed, say so and stop. If something changed, suggest a new version. Ask about any entry that is gone, because a removed entry stays in the older versions on Zenodo.

## 4. Make the draft

Do the dry run first and show what it would send. It reads Zenodo with the token and writes nothing.

```
npm run archive -- draft
```

**STOP.** Say: "The dry run is above. May I make one draft version on Zenodo? It will not be published." Wait for a yes in this conversation.

```
npm run archive -- draft --confirm
```

Give the maintainer the address it prints, and ask them to look at the files, the title, the authors and the description.

| It says | What to do |
|---|---|
| A draft is already open | It may be somebody's work. The maintainer publishes or discards it on Zenodo |
| A draft may have been made | The answer was lost. The maintainer looks at their uploads on Zenodo before anything else |
| May not have made, left alone | Someone else opened a draft. Stop and tell the maintainer |
| Discarding draft | It failed and cleaned up after itself. Report the cause before you try again |
| Fewer entries than the newest version | Find out why. Use `--force` only when the maintainer agrees |

Never use `--force` to get past a message you have not explained to the maintainer.

## A draft that is out of date

When a draft that this tool made holds old data, discard it and make a new one. It deletes only a draft made by the draft command from that export, and never a published version. Dry run first, then with a yes:

```
npm run archive -- discard --draft <number> --export ../reports/archive/<folder of that draft> --confirm
```

## 5. Publish

**STOP.** You cannot publish. Say: "When the draft looks right, please run this in your own terminal and type the number of the draft when it asks."

```
cd tools
npm run archive -- publish --draft <number> --confirm
```

It checks the record, the files and the checksums again, publishes, and writes `registry-ui/public/archive.json`. If it ends with code 3, Zenodo does not show the version yet, so run `refresh-site` after a few minutes.

## 6. Update the Download page

```
npm run archive -- refresh-site
```

This reads Zenodo without a token and needs no publish before it. Show the difference of `registry-ui/public/archive.json`, and say that it has to be committed and the site built again.

## The token file

The maintainer makes it once, and you do not see it. The token needs `deposit:write` and `deposit:actions`. In the root of the repository, in their own terminal:

```
umask 077
read -rs token && printf '%s' "$token" > secrets/zenodo_token; unset token
```

Git ignores the file, and the tool refuses any mode but 600. Each worktree has its own `secrets` folder, so run the tool where the file is, or give `--token-file`.

## Rehearse on the sandbox

Add `--sandbox --sandbox-concept <number>` to `status`, `draft` and `publish`. The sandbox needs a token of its own in `secrets/zenodo_sandbox_token`. Nothing from the sandbox reaches the Download page.
