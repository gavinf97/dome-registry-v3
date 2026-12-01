---
name: journals-refresh
description: Rebuild and review the fixed journal list. Use for "refresh the journals", "update the journal list", "a journal is missing from the list", or when the Observatory journal table has changed. Not for opening a journal for review, adding one journal, or giving curator rights, which an admin does on the site.
---

# Journals refresh

`tools/journals` builds `registry-ws/assets/journals/journals.v<date>.json` and its lock file. The NLM id is the identity of a journal. The builder never joins two names because they look alike.

Use Python 3 with no packages. Network use is GET only, with the User-Agent in `common.py`. Never add a name or an email address to a request.

## Build

1. Download the NLM list to a temporary folder: `curl -A 'dome-registry/3 (research software)' -o J_Entrez.txt https://ftp.ncbi.nlm.nih.gov/pubmed/J_Entrez.txt`. It is not kept in git.
2. If the Observatory table has changed, run `python3 tools/journals/import_names.py <table_journals_all.csv> tools/journals/sources/observatory-names.tsv --live`. Compare the two lines of totals. The public API returns 200 rows at most, so the full table comes from the research project.
3. Run `python3 tools/journals/fetch_evidence.py --nlm J_Entrez.txt --names tools/journals/sources/observatory-names.tsv --output tools/journals/sources/epmc-evidence.json --min-positive 5`. It asks Europe PMC for ids, one request at a time. A run can be stopped and continued. Europe PMC is sometimes slow, so allow an hour.
4. Run `python3 tools/journals/build.py --nlm J_Entrez.txt --date <YYYY-MM-DD>`. Add `--nlm-date`, `--names-date` and `--evidence-date` when a source is older than the build.
5. Run it again with `--check`. It must say "ok".
6. Delete the old `journals.v*.json` and `observatory-names.v*.json`. The lock file names the ones in use.

## Review

Read the difference of `tools/journals/report.json` with the maintainer before you commit.

- `added`: journals Europe PMC gives an NLM id for and the NLM list does not hold.
- `merged`: several Observatory names for one NLM record. Read the new ones.
- `disagreed`: the name points to one record and Europe PMC to another. Europe PMC was used. Check each one by hand.
- `ambiguous` and `ambiguousKeys`: two records share a name. The service answers null. Do not force a choice.
- `unmatched`: names with no NLM record. Most are conference volumes. A journal that people ask for is added by an admin on the site.
- A fall in `recordsInObservatory` or `records` needs a reason.

## Test and load

1. `python3 -m unittest discover -s tools/journals`
2. In `registry-ws`: `npm test`, `npm run test:db`, `npm run build`. The tests check the lock, the keys and the preprint servers.
3. `node dist/journals/load-journals.js` prints the plan and writes nothing. Show the plan to the maintainer.
4. Add `--confirm` after the maintainer agrees. The loader keeps `active`, the alert mailbox, journals an admin added, and journals no longer listed. A second run must report `added: 0` and `changed: 0`.

The fixed preprint servers are in `build.py` and in `registry-ws/src/journals/preprint-servers.ts`. Change both together.
