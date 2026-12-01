#!/usr/bin/env python3
"""Builds the fixed journal list that registry-ws loads.

Inputs: the NLM journal list (ids, names, abbreviations, ISSNs), the Observatory journal names, and
the Europe PMC evidence for names that need it. It also writes the one name that each journal has in
the Observatory. The same inputs and date always give the same bytes.

Rules:
- The NLM id is the identity of a journal. Two NLM records are never merged.
- An Observatory name joins a record when it is exactly that record's title, when Europe PMC gives
  that record's NLM id or an ISSN only that record holds, or when its folded key belongs to one record
  and Europe PMC does not disagree.
- A key held by two records stays on both. The service answers null for it.
- Preprint servers get an id of the form server:<slug> in place of their NLM record.
"""

import argparse
import hashlib
import json
import os
import re
import sys
from collections import Counter, defaultdict

from common import (
    EPMC_URL,
    NLM_URL,
    OBSERVATORY_URL,
    compact,
    journal_key,
    read_names,
    read_nlm,
    sha256,
    valid_issn,
)

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, "..", "..", "registry-ws", "assets", "journals")
MAX_BYTES = 6_000_000
COLUMNS = ["id", "name", "abbreviation", "issns", "aliases", "kind", "inObservatory", "nlmIds"]

# slug, name, NLM id, other names. registry-ws/src/journals/preprint-servers.ts must agree.
SERVERS = [
    ("arxiv", "arXiv", "101759493", ["arXiv (Cornell University)"]),
    ("biorxiv", "bioRxiv", "101680187", ["bioRxiv (Cold Spring Harbor Laboratory)"]),
    ("chemrxiv", "ChemRxiv", "101720906", []),
    ("medrxiv", "medRxiv", "101767986", ["medRxiv (Cold Spring Harbor Laboratory)"]),
    ("osf", "OSF Preprints", "", ["OSF", "Open Science Framework"]),
    ("preprints-org", "Preprints.org", "101762419", ["Preprints", "Preprints (Basel)"]),
    ("research-square", "Research Square", "101768035", ["ResearchSquare"]),
    ("ssrn", "SSRN", "101768030", ["SSRN Electronic Journal", "Social Science Research Network"]),
]
# NLM records that are preprint servers outside the fixed list above. They keep their NLM id.
OTHER_PREPRINTS = {"101680891", "9918540385606676", "9918627982906676", "9918627983006676"}


def base_records(nlm):
    """The list before Observatory names are added, by id, and NLM id to list id."""
    records, by_nlm = {}, {}
    servers = {nlm_id: slug for slug, _, nlm_id, _ in SERVERS if nlm_id}
    for r in nlm:
        if r["id"] in servers:
            continue
        abbreviation = r["med"] or r["iso"]
        aliases = {r["iso"]} - {"", r["name"], abbreviation}
        records[r["id"]] = {
            "id": r["id"],
            "name": r["name"],
            "abbreviation": "" if abbreviation == r["name"] else abbreviation,
            "issns": set(r["issns"]),
            "aliases": aliases,
            "kind": "preprint" if r["id"] in OTHER_PREPRINTS else "journal",
            "nlmIds": [],
        }
        by_nlm[r["id"]] = r["id"]
    nlm_by_id = {r["id"]: r for r in nlm}
    for slug, name, nlm_id, others in SERVERS:
        source = nlm_by_id.get(nlm_id)
        if nlm_id and not source:
            raise SystemExit(f"NLM record {nlm_id} for {name} is missing")
        extra = [source["name"], source["med"], source["iso"]] if source else []
        records[f"server:{slug}"] = {
            "id": f"server:{slug}",
            "name": name,
            "abbreviation": "",
            "issns": set(source["issns"]) if source else set(),
            "aliases": set(others + extra) - {"", name},
            "kind": "preprint",
            "nlmIds": [nlm_id] if nlm_id else [],
        }
        if nlm_id:
            by_nlm[nlm_id] = f"server:{slug}"
    return records, by_nlm


def keys_of(record):
    names = [record["name"], record["abbreviation"], *record["aliases"]]
    return {k for k in map(journal_key, names) if k}


def index(records):
    keys, issns, titles = defaultdict(set), defaultdict(set), defaultdict(set)
    for record in records.values():
        titles[record["name"]].add(record["id"])
        for k in keys_of(record):
            keys[k].add(record["id"])
        for issn in record["issns"]:
            issns[issn].add(record["id"])
    return keys, issns, titles


def add_from_evidence(records, by_nlm, evidence):
    """Adds journals that Europe PMC gives one NLM id for and the NLM list does not hold.

    J_Entrez.txt leaves out some journals that have an NLM id. Every paper that was asked about has
    to agree on the id.
    """
    added = []
    held = {issn for record in records.values() for issn in record["issns"]}
    for name, found in sorted(evidence.items()):
        ids = list(found["nlmIds"])
        if len(ids) != 1 or ids[0] in by_nlm or found["nlmIds"][ids[0]] != found["same"]:
            continue
        issns = {i for i, n in found["issns"].items() if valid_issn(i) and n == found["same"]}
        if not re.fullmatch(r"[0-9A-Z]{4,20}", ids[0]) or issns & held:
            continue
        records[ids[0]] = {
            "id": ids[0],
            "name": name,
            "abbreviation": "",
            "issns": issns,
            "aliases": set(),
            "kind": "journal",
            "nlmIds": [],
        }
        by_nlm[ids[0]] = ids[0]
        held |= issns
        added.append([ids[0], name, sorted(issns)])
    return added


def add_observatory(records, by_nlm, names, evidence):
    """Attaches Observatory names. Returns the report rows."""
    keys, issns, titles = index(records)
    in_observatory, attached = set(), defaultdict(list)
    report = {"unmatched": [], "ambiguous": [], "disagreed": [], "notAsked": 0}
    how = Counter()
    papers = Counter()

    for name, screened, positive in names:
        exact = titles.get(name, set())
        by_key = keys.get(journal_key(name), set())
        found = evidence.get(name)
        proven = set()
        if found:
            proven = {by_nlm[i] for i in found["nlmIds"] if i in by_nlm}
            # An NLM id is stronger than an ISSN. Use ISSNs only when no id was given.
            if not proven:
                for issn in found["issns"]:
                    holders = issns.get(issn, set())
                    if valid_issn(issn) and len(holders) == 1:
                        proven |= holders
        elif len(exact) != 1:
            report["notAsked"] += 1

        if len(exact) == 1:
            method, target = "title", next(iter(exact))
        elif len(proven) == 1:
            method, target = "europePmcId", next(iter(proven))
            if by_key and target not in by_key:
                report["disagreed"].append([name, positive, sorted(by_key), target])
        elif len(proven) > 1 or len(by_key) > 1:
            method, target = "ambiguous", None
            report["ambiguous"].append([name, positive, sorted(proven or by_key)])
        elif len(by_key) == 1:
            method, target = "uniqueKey", next(iter(by_key))
        else:
            method, target = "unmatched", None
            report["unmatched"].append([name, positive])

        how[method] += 1
        papers[method] += positive
        if target:
            in_observatory.add(target)
            attached[target].append((name, method))

    merged = []
    for target, variants in sorted(attached.items()):
        record = records[target]
        for name, method in variants:
            if name not in (record["name"], record["abbreviation"]):
                record["aliases"].add(name)
        if len(variants) > 1:
            merged.append([target, record["name"], sorted([n, m] for n, m in variants)])
    report["merged"] = merged
    return in_observatory, how, papers, report, attached


def observatory_names(attached, names):
    """The name each journal has in the Observatory, by id: the spelling with most screened papers."""
    size = {name: (screened, positive) for name, screened, positive in names}
    return {
        target: min((name for name, _ in variants), key=lambda n: (-size[n][0], -size[n][1], n))
        for target, variants in attached.items()
    }


def names_file(version, chosen):
    lines = [f"{compact(i)}:{compact(name)}" for i, name in sorted(chosen.items())]
    body = ",\n".join(lines)
    return f'{{"format":1,"version":{compact(version)},"names":{{\n{body}\n}}}}\n'.encode("ascii")


def names_lock(version, data, count):
    return {
        "file": f"observatory-names.{version}.json",
        "bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "names": count,
    }


def build(args):
    nlm = read_nlm(args.nlm)
    if len(nlm) < 30_000 or len({r["id"] for r in nlm}) != len(nlm):
        raise SystemExit("The NLM list looks incomplete or repeats an id. Nothing was written.")
    names = read_names(args.names)
    evidence = {}
    if os.path.exists(args.evidence):
        with open(args.evidence, encoding="utf-8") as handle:
            evidence = json.load(handle)

    records, by_nlm = base_records(nlm)
    added = add_from_evidence(records, by_nlm, evidence)
    in_observatory, how, papers, report, attached = add_observatory(records, by_nlm, names, evidence)
    keys, issns, _ = index(records)
    ambiguous_keys = {k: sorted(v) for k, v in sorted(keys.items()) if len(v) > 1}
    shared_issns = {k: sorted(v) for k, v in sorted(issns.items()) if len(v) > 1}

    lines = []
    for record in sorted(records.values(), key=lambda r: r["id"]):
        row = [
            record["id"],
            record["name"],
            record["abbreviation"],
            sorted(record["issns"]),
            sorted(record["aliases"]),
            record["kind"],
            1 if record["id"] in in_observatory else 0,
            record["nlmIds"],
        ]
        # Most rows end with an empty list. Leave it out to keep the file small.
        lines.append(compact(row[:-1] if not row[-1] else row))
    # The keys follow from the names. Leaving them out saves 2.5 MB, and the digest in the lock file
    # lets the loader prove that it computes the same ones.
    key_lines = sorted(f"{r['id']}\t{k}\n" for r in records.values() for k in keys_of(r))
    version = f"v{args.date}"
    text = (
        '{"format":1,"version":%s,"columns":%s,"rows":[\n' % (compact(version), compact(COLUMNS))
        + ",\n".join(lines)
        + "\n]}\n"
    )
    data = text.encode("ascii")
    if len(data) > MAX_BYTES:
        raise SystemExit(f"The list is {len(data)} bytes, over the limit of {MAX_BYTES}.")

    with_ai = [n for n in names if n[2] > 0]
    matched = {"title", "europePmcId", "uniqueKey"}
    total_papers = sum(n[2] for n in names)
    counts = {
        "records": len(records),
        "recordsAddedFromEuropePmc": len(added),
        "recordsInObservatory": len(in_observatory),
        "keys": len(keys),
        "ambiguousKeys": len(ambiguous_keys),
        "sharedIssns": len(shared_issns),
        "invalidIssnsDropped": sum(len(r["badIssns"]) for r in nlm),
        "observatoryNames": len(names),
        "observatoryNamesWithAiPapers": len(with_ai),
        "namesMatched": {k: how[k] for k in sorted(how)},
        "aiPapersInMatchedNames": sum(v for k, v in papers.items() if k in matched),
        "aiPapersWithJournalName": total_papers,
        "namesMatchedWithAiPapers": len(with_ai)
        - sum(1 for key in ("unmatched", "ambiguous") for row in report[key] if row[1] > 0),
        "recordsWithSeveralNames": len(report["merged"]),
        "namesThatNeededEvidenceAndWereNotAsked": report["notAsked"],
    }

    file_name = f"journals.{version}.json"
    chosen = observatory_names(attached, names)
    names_data = names_file(version, chosen)
    names_entry = names_lock(version, names_data, len(chosen))
    lock = {
        "version": version,
        "file": file_name,
        "bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "keysSha256": hashlib.sha256("".join(key_lines).encode("ascii")).hexdigest(),
        "counts": counts,
        "observatoryNames": names_entry,
        "sources": [
            {
                "name": "NLM journal list",
                "url": NLM_URL,
                "retrieved": args.nlm_date or args.date,
                "sha256": sha256(args.nlm),
            },
            {
                "name": "DOME Observatory journal table",
                "url": OBSERVATORY_URL,
                "note": "Full table from the research project. Totals equal the public API.",
                "retrieved": args.names_date or args.date,
                "sha256": sha256(args.names),
            },
            {
                "name": "Europe PMC journal ids",
                "url": EPMC_URL,
                "retrieved": args.evidence_date or args.date,
                "sha256": sha256(args.evidence) if evidence else None,
                "namesAsked": len(evidence),
            },
        ],
    }
    for key in ("unmatched", "ambiguous", "disagreed"):
        report[key].sort(key=lambda row: (-row[1], row[0]))
    report_out = {
        "version": version,
        "counts": counts,
        "legend": {
            "added": "[id, name, ISSNs] for journals from Europe PMC that the NLM list does not hold",
            "merged": "[id, name, [[Observatory name, how it was matched]]]",
            "unmatched": "[Observatory name, AI methods papers]",
            "ambiguous": "[Observatory name, AI methods papers, candidate ids]",
            "disagreed": "[Observatory name, AI methods papers, ids by key, id by Europe PMC]",
            "ambiguousKeys": "key to ids. The service answers null for these.",
            "sharedIssns": "ISSN to ids. The service answers null for these.",
        },
        "added": added,
        "merged": report["merged"],
        "disagreed": report["disagreed"],
        "ambiguous": report["ambiguous"],
        "unmatched": report["unmatched"],
        "ambiguousKeys": ambiguous_keys,
        "sharedIssns": shared_issns,
    }

    asset_path = os.path.join(args.assets, file_name)
    lock_path = os.path.join(args.assets, "journals.lock.json")
    report_path = os.path.join(args.report_dir, "report.json")
    outputs = [
        (asset_path, data),
        (os.path.join(args.assets, names_entry["file"]), names_data),
        (lock_path, (json.dumps(lock, ensure_ascii=True, sort_keys=True, indent=2) + "\n").encode()),
        (report_path, render_report(report_out).encode()),
    ]
    print(json.dumps(counts, indent=2))
    print(f"{file_name}: {len(data)} bytes, sha256 {lock['sha256']}")
    if args.check:
        different = []
        for path, content in outputs:
            if read(path) != content:
                different.append(os.path.basename(path))
        print("check:", "different: " + ", ".join(different) if different else "ok")
        sys.exit(1 if different else 0)
    for path, content in outputs:
        with open(path, "wb") as handle:
            handle.write(content)
        print("wrote", os.path.relpath(path))


def read(path):
    if not os.path.exists(path):
        return None
    with open(path, "rb") as handle:
        return handle.read()


def render_report(report):
    """One line for each row, so a review reads as a plain difference."""
    parts = []
    for key, value in report.items():
        if isinstance(value, list) and value:
            body = "[\n" + ",\n".join(compact(v) for v in value) + "\n]"
        elif isinstance(value, dict) and key in ("ambiguousKeys", "sharedIssns"):
            body = "{\n" + ",\n".join(f"{compact(k)}:{compact(v)}" for k, v in value.items()) + "\n}"
        else:
            body = json.dumps(value, ensure_ascii=True, indent=2)
        parts.append(f"{compact(key)}: {body}")
    return "{\n" + ",\n".join(parts) + "\n}\n"


def main():
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    sources = os.path.join(HERE, "sources")
    parser.add_argument("--nlm", required=True, help="J_Entrez.txt")
    parser.add_argument("--date", required=True, help="YYYY-MM-DD, names the version")
    parser.add_argument("--names", default=os.path.join(sources, "observatory-names.tsv"))
    parser.add_argument("--evidence", default=os.path.join(sources, "epmc-evidence.json"))
    parser.add_argument("--nlm-date")
    parser.add_argument("--names-date")
    parser.add_argument("--evidence-date")
    parser.add_argument("--assets", default=ASSETS)
    parser.add_argument("--report-dir", default=HERE)
    parser.add_argument("--check", action="store_true", help="Compare with the files on disk")
    build(parser.parse_args())


if __name__ == "__main__":
    main()
