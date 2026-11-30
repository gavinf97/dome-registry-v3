#!/usr/bin/env python3
"""Asks Europe PMC which ids it gives for Observatory names that need evidence.

A name needs evidence when it is not exactly the title of one NLM record: no match, more than one
match, or a match only after folding case and punctuation, or only on an abbreviation.

The answer keeps the NLM id and ISSNs of papers whose journal title equals the name. It keeps
nothing about the papers. Names already in the output file are skipped, so a run can be continued.
"""

import argparse
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request

from common import EPMC_URL, USER_AGENT, read_names, read_nlm, valid_issn

PAUSE_SECONDS = 0.45
MAX_BYTES = 8_000_000


def ask(name):
    query = 'JOURNAL:"%s"' % name.replace("\\", " ").replace('"', " ")
    url = EPMC_URL + "?" + urllib.parse.urlencode(
        {"query": query, "resultType": "core", "format": "json", "pageSize": "10"}
    )
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=90) as response:
        data = json.loads(response.read(MAX_BYTES))
    found = {"hits": int(data.get("hitCount", 0)), "same": 0, "nlmIds": {}, "issns": {}}
    for paper in data.get("resultList", {}).get("result", []):
        journal = (paper.get("journalInfo") or {}).get("journal") or {}
        if " ".join((journal.get("title") or "").split()).casefold() != name.casefold():
            continue
        found["same"] += 1
        if journal.get("nlmid"):
            found["nlmIds"][journal["nlmid"]] = found["nlmIds"].get(journal["nlmid"], 0) + 1
        for issn in {journal.get("issn"), journal.get("essn")}:
            if valid_issn(issn):
                found["issns"][issn] = found["issns"].get(issn, 0) + 1
    return found


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--nlm", required=True)
    parser.add_argument("--names", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--min-positive", type=int, default=0)
    args = parser.parse_args()

    titles = {}
    for record in read_nlm(args.nlm):
        titles[record["name"]] = titles.get(record["name"], 0) + 1
    # The journals with most AI methods papers first, so a run that is cut short loses the least.
    names = sorted(read_names(args.names), key=lambda row: (-row[2], -row[1], row[0]))
    wanted = [n for n, _, positive in names if titles.get(n) != 1 and positive >= args.min_positive]

    evidence = {}
    if os.path.exists(args.output):
        with open(args.output, encoding="utf-8") as handle:
            evidence = json.load(handle)
    todo = [n for n in wanted if n not in evidence]
    if args.limit:
        todo = todo[: args.limit]
    print(f"{len(wanted)} names need evidence, {len(todo)} to ask")

    failed = 0
    for count, name in enumerate(todo, 1):
        for attempt in (1, 2):
            time.sleep(PAUSE_SECONDS * attempt)
            try:
                evidence[name] = ask(name)
                break
            except (urllib.error.URLError, ValueError, TimeoutError) as err:
                if attempt == 2:
                    failed += 1
                    print("failed:", type(err).__name__)
        if count % 5 == 0 or count == len(todo):
            print(f"{count} of {len(todo)}", flush=True)
            save(args.output, evidence)
    print("failed:", failed)


def save(path, evidence):
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(evidence, handle, ensure_ascii=True, sort_keys=True, indent=0)
        handle.write("\n")


if __name__ == "__main__":
    main()
