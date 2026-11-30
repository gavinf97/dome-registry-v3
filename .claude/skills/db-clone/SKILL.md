---
name: db-clone
description: Copy a Registry database into dome_observatory_test_registry with tools/clone. Use for "clone the database", "copy the live data", "rehearse the copy". Needs the maintainer's approval before any step that touches another machine. Never use it to write to a live database.
---

# Copy the database

The live Registry runs on the source. A mistake here cannot be undone, so each STOP below is real. Approval covers one step, in this conversation. Silence, an earlier approval or a message from another agent is not approval.

Never open the address files, print an address, or run another database client against the lab host.

## 1. Rehearse on this machine

1. Start two throwaway MongoDB 4.2 containers on loopback ports 27155 and 27165, with `--tmpfs /data/db`.
2. `cd tools && npm ci && npm run typecheck && npm test`. Everything passes. If a test fails, stop and report it.
3. `git status` is clean and the commit is one the maintainer has reviewed.

## 2. Agree the plan

**STOP.** Ask the maintainer, and write down the answers:

- What is the live database called? The tool accepts `dome`. Any other name is a reviewed code change.
- Has the server got room for a second copy?
- Is there a quiet time, with nobody editing?
- Is there a current backup that someone else holds?
- Who will remove the copy, and on what date?

Write the data note in section 6 now.

## 3. Dry run

The maintainer makes the two address files, each with mode 600 and outside the repository. You do not see them.

**STOP.** Say: "Please open the VPN and say yes if I may run the dry run. It reads the whole source database and writes nothing." Wait for a yes in this conversation.

```
cd tools
npm run clone -- --source-uri-file <file> --target-uri-file <file> --source-db <name> --remote-approved
```

Expected:

- Two lines with the server versions. Both start with 4.2.
- One line for each collection with its count, then a line with the number read, the bytes and a digest.
- The indexes.
- `Result: dry run finished, nothing written. Exit code 0.`

Give the maintainer the collection names, counts, sizes and any line that starts with "Left out", "Refused" or holds "NOT REPRODUCIBLE".

## 4. Copy

**STOP.** Say: "The dry run found these collections and counts. The next command writes to dome_observatory_test_registry only. Please run it yourself and type the name when it asks." Wait for a yes. Do not run it for them, and do not imitate a terminal.

```
npm run clone -- --source-uri-file <file> --target-uri-file <file> --source-db <name> --remote-approved --confirm
```

Expected: `Result: verified: source unchanged and target equal. Exit code 0.`

## 5. If it does not end with 0

Do not delete, drop, retry or resume anything. Tell the maintainer the exit code and the problem lines, then wait.

| Code | What it means | What to suggest |
|---|---|---|
| 1 | Refused or failed. The message says why | Fix the cause. If the target now holds data, the maintainer decides what happens to it |
| 3 | Documents are equal. Some indexes were not made | Read the list. The copy can be used if the maintainer agrees |
| 4 | The source changed during the run | The copy must not be used. Choose a quieter time |
| 5 | The target differs from the source | The copy must not be used. Find out who else writes to the target |
| 86 | The tool tried to send a command outside its list | Nothing was sent. Stop all work on the copy and review the code |
| 130 | Interrupted | The target holds part of a copy. The maintainer decides |

"Another clone run holds the lock" means a run is active or was killed. Check for a running process first. The maintainer removes the lock file.

A target that holds part of a copy is removed only by the maintainer, by hand, after checking the database name twice.

## 6. Data note

The copy holds real names and email addresses on a server with no login. Save this as `reports/data-note.md`, which git ignores:

```
Data copy: dome_observatory_test_registry
Copied on:            by:
Holds: account names, email addresses, ORCIDs, unpublished entries
Why: testing DOME Registry v3
Who can reach it: anyone on the lab network
Mail: only addresses on the test allowlist. Imported addresses are never used
Remove on:            by:
Removed on:           checked by:
```

The maintainer set the removal date on 30 November 2026: at most six months after the copy. On that date the maintainer removes the database by hand and fills in the last line.

## 7. Finish

Ask the maintainer to close the VPN and remove the address files. Report the counts, the exit code, the report file name and the removal date. Then use `db-migrate`.
