---
name: db-migrate
description: Turn the raw copy in dome_observatory_test_registry into v3 entries, revisions and audit events with tools/migrate, and verify the result. Use for "migrate the data", "import the v1 entries", "verify the migration". Needs a verified copy from db-clone and the maintainer's approval for each step on another machine.
---

# Migrate the copy

The migration reads `reviews` and `users` in `dome_observatory_test_registry` and inserts into `entries`, `revisions` and `audit_events`. It cannot update. Only published reviews are imported: drafts, and the entries in `tools/migrate/left-out.json`, stay in the raw copy. Pass `--exclude migrate/left-out.json` to every command here. Each STOP needs a yes from the maintainer in this conversation.

## 1. Before

1. `db-clone` ended with exit code 0, or 3 with the maintainer's agreement.
2. `cd tools && npm ci && npm run typecheck && npm test` passes.
3. With the API code present, no test says "not merged yet". Those tests prove that the audit seal and the schema form match the API.

## 2. Dry run

**STOP.** Say: "Please open the VPN and say yes if I may run the migration dry run. It reads dome_observatory_test_registry and writes nothing."

```
cd tools
npm run migrate -- run --uri-file <file> --remote-approved
```

Expected: the number of reviews, `to import: <n>`, then counts for each kind of finding. Exit code 0, or 3 when some records need a decision.

Two files appear in `reports/`. Show the maintainer, from the first one:

- `blocked`: records with a missing or shared short id or uuid. They are left out until someone decides.
- `duplicatePapers`: entries for the same paper. They are imported as they are and never joined.
- `scoreDifferences`: the old and the new score for each entry. **The maintainer signs this list off.**
- `notes`: each conversion, extra key, owner fault and date fault, with the short ids.
- `missingIndexes`.

Copy the sign-off to the decisions log without any personal data.

## 3. Journals

The second file, `migrate-journal-lookup`, lists the identifiers and the old journal text for each short id. It holds published entries only.

Make the mapping with the journals code: a JSON object of short id to journal id, holding only the ones that resolved. Run the dry run again with `--journals <file>` and show what is still unresolved. The mapping is only used when an entry is first imported, so finish it before step 5.

## 4. Indexes

**STOP.** This writes to the test database. Ask for a yes. Then the maintainer runs `npm run indexes -- --confirm` in `registry-ws` with the test database settings. A second dry run lists no missing indexes.

## 5. Write

**STOP.** Say: "The next command writes <n> entries to dome_observatory_test_registry. May I run it?" After a yes, add `--approved-database dome_observatory_test_registry`, starting with `--limit 3`. Never imitate a terminal.

```
npm run migrate -- run --uri-file <file> --signing-key-file <file> --journals <file> --remote-approved --limit 3 --confirm
```

The signing key file must be the one the API uses on this database. With another key the API reports every trail as changed.

Open the three entries in the running site: one published, its version list and its trail. If they are right, run the same command without `--limit`.

## 6. Verify

```
npm run migrate -- verify --uri-file <file> --signing-key-file <file> --remote-approved
```

Expected: the counts, then `Result: verified.` Records that were blocked in step 2 are listed as failures until someone decides about them. Nothing else may be listed.

Run the write command once more. It must say `unchanged` for every entry and change nothing.

## 7. If a check fails

Do not edit or delete a document by hand. Give the maintainer the failed check and the short ids from the report.

| Message | What to do |
|---|---|
| stopped. The same command can be run again | Fix the cause and run the same command. It completes what is missing |
| conflict | An id is already used by another entry, or a half-written revision differs. A person decides |
| source changed, entry left alone | The raw copy was changed after the import. Find out who changed it |
| edited since import | Expected once people use the site |
| the imported version was altered | Someone changed version 1 in the database. Treat it as a security fault |
| the audit chain does not verify | Check that the key is the right one. If it is, treat it as a security fault |
| does not follow schema v1.0.0 | The path is in the report. Usually a uuid in another form. A person decides |
| a name or address from users was carried over | Stop. Close access to the site until it is understood |

## 8. Take imported entries out

`npm run migrate -- remove --exclude <file> ...` removes the imported copies of drafts and of the listed entries, but only when nobody has worked on them. It saves them to `reports/` first and never touches the raw copy.

**STOP.** Show the dry run counts and ask for a yes before `--confirm`.

## 9. Finish

Ask the maintainer to close the VPN and remove the address and key files. Report the counts and the lists that still need a decision. The copy has no removal date.
