#!/usr/bin/env python3
"""Trims the Observatory journal table to the three columns the builder reads.

The table is analysis/paper_figures/07_journal_insights/output/table_journals_all.csv in
dome-ml-observatory-research. It holds journal names and counts, and no personal data.

With --live, the public API is asked for its totals so the table can be checked for age.
"""

import argparse
import csv
import json
import urllib.request

from common import OBSERVATORY_URL, USER_AGENT


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("table")
    parser.add_argument("output")
    parser.add_argument("--live", action="store_true")
    args = parser.parse_args()

    with open(args.table, encoding="utf-8", newline="") as handle:
        rows = [
            (" ".join(r["journal"].split()), int(r["screened"]), int(r["positive"]))
            for r in csv.DictReader(handle)
            if r["journal"].strip()
        ]
    rows.sort()
    with open(args.output, "w", encoding="utf-8", newline="") as handle:
        out = csv.writer(handle, delimiter="\t", lineterminator="\n")
        out.writerow(["name", "screened", "positive"])
        out.writerows(rows)
    totals = {
        "journalsScreened": len(rows),
        "journals": sum(1 for r in rows if r[2] > 0),
        "screened": sum(r[1] for r in rows),
        "positive": sum(r[2] for r in rows),
    }
    print("table", totals)

    if args.live:
        request = urllib.request.Request(
            OBSERVATORY_URL + "?q=&limit=200&sort=count", headers={"User-Agent": USER_AGENT}
        )
        with urllib.request.urlopen(request, timeout=30) as response:
            live = json.load(response)
        print("live ", {k: live["corpus"][k] for k in totals}, live["generated"])
        known = {r[0]: r for r in rows}
        missing = [r["journal"] for r in live["rows"] if r["journal"] not in known]
        print("first 200 live names missing from the table:", missing or "none")


if __name__ == "__main__":
    main()
