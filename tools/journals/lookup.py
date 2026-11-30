#!/usr/bin/env python3
"""Finds the journal id of each published imported entry, from Europe PMC and then the fixed list.

Reads the lookup report of a migration dry run, which holds published entries only, and writes the
JSON file that `npm run migrate -- run --journals` takes. Sends identifiers and nothing else.
Usage: lookup.py <lookup-report.json> <journals.json> <output.json>
"""
import json
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request

API = "https://www.ebi.ac.uk/europepmc/webservices/rest/search"
BATCH = 25
PAUSE = 0.5


def fold(text):
    text = unicodedata.normalize("NFKD", text.replace("&", " and ")).lower()
    text = "".join(c for c in text if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]", "", re.sub(r"^the\s+", "", text.strip()))


def ask(query):
    data = urllib.parse.urlencode({"query": query, "resultType": "core", "format": "json", "pageSize": 100})
    request = urllib.request.Request(f"{API}?{data}", headers={"User-Agent": "dome-registry/3 (research software)"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return json.load(response)["resultList"]["result"]
        except Exception:
            time.sleep(3 * (attempt + 1))
    return None


def main(report, journals, output):
    entries = json.load(open(report))
    table = json.load(open(journals))
    column = {name: i for i, name in enumerate(table["columns"])}
    ids, issns, keys = set(), {}, {}
    for short in table["rows"]:
        row = short + [None] * (len(table["columns"]) - len(short))  # trailing empty columns are left out
        jid = row[column["id"]]
        ids.add(jid)
        for other in row[column["nlmIds"]] or []:
            issns.setdefault(("nlm", str(other)), set()).add(jid)
        for issn in row[column["issns"]] or []:
            issns.setdefault(("issn", issn), set()).add(jid)
        names = [row[column["name"]], row[column["abbreviation"]], *(row[column["aliases"]] or [])]
        for name in filter(None, names):
            keys.setdefault(fold(name), set()).add(jid)

    def only(found):
        return next(iter(found)) if found and len(found) == 1 else None

    terms = {}
    for sid, e in entries.items():
        if e.get("pmid"):
            terms[f'(EXT_ID:{e["pmid"]} AND SRC:MED)'] = ("pmid", e["pmid"])
        elif e.get("pmcid"):
            terms[f'PMCID:{e["pmcid"]}'] = ("pmcid", e["pmcid"])
        elif e.get("doi") and '"' not in e["doi"]:
            terms[f'DOI:"{e["doi"]}"'] = ("doi", e["doi"])
    found, failed = {}, 0
    wanted = list(terms)
    for start in range(0, len(wanted), BATCH):
        results = ask(" OR ".join(wanted[start:start + BATCH]))
        if results is None:
            failed += 1
            continue
        for r in results:
            j = (r.get("journalInfo") or {}).get("journal") or {}
            jid = str(j["nlmid"]) if str(j.get("nlmid")) in ids else None
            jid = jid or only(issns.get(("nlm", str(j.get("nlmid")))))
            for issn in (j.get("essn"), j.get("issn")):
                jid = jid or only(issns.get(("issn", issn)))
            publisher = ((r.get("bookOrReportDetails") or {}).get("publisher") or "").strip()
            if not jid and r.get("source") == "PPR" and publisher:
                jid = only({k for k in keys.get(fold(publisher), ()) if k.startswith("server:")})
            if not jid:
                continue
            for kind, value in (("pmid", r.get("pmid")), ("pmcid", r.get("pmcid")), ("doi", (r.get("doi") or "").lower())):
                if value:
                    found[(kind, str(value).lower())] = jid
        time.sleep(PAUSE)

    mapping, how = {}, {"europe_pmc": 0, "exact_name": 0, "none": 0}
    unresolved = {}
    for sid, e in entries.items():
        assert e.get("public") is True
        jid = next((found[k] for k in ((n, str(e.get(n) or "").lower()) for n in ("pmid", "pmcid", "doi")) if k in found), None)
        if jid:
            how["europe_pmc"] += 1
        else:
            jid = only(keys.get(fold(e.get("journalText") or ""))) if fold(e.get("journalText") or "") else None
            how["exact_name" if jid else "none"] += 1
        if jid:
            mapping[sid] = jid
        else:
            text = e.get("journalText") or "(empty)"
            unresolved[text] = unresolved.get(text, 0) + 1
    json.dump(mapping, open(output, "w"), indent=0, sort_keys=True)
    print(json.dumps({"entries": len(entries), "failedBatches": failed, **how}, indent=1))
    print("not matched:", sorted(unresolved.items(), key=lambda x: -x[1])[:15])


if __name__ == "__main__":
    main(*sys.argv[1:4])
