#!/usr/bin/env python3
"""Finds the journal id of each published imported entry, from Europe PMC and then the fixed list.

Reads the lookup report of a migration dry run, which holds published entries only, and writes the
JSON file that `npm run migrate -- run --journals` takes. Sends identifiers and nothing else.
The DOI decides. Many PMIDs in the old Registry belong to another paper, so a PMID or PMCID is used
only for an entry without a DOI. Each answer is kept in <output>.cache, so a stopped run continues.
Entries whose journal differs from their own journal text are listed for a person.
Usage: lookup.py <lookup-report.json> <journals.json> <output.json>
"""
import json
import os
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request

API = "https://www.ebi.ac.uk/europepmc/webservices/rest/search"
BATCH = 25
PAUSE = 0.5
KEPT = ("pmid", "pmcid", "doi", "source", "journalInfo", "bookOrReportDetails")


def fold(text):
    text = unicodedata.normalize("NFKD", text.replace("&", " and ")).lower()
    text = "".join(c for c in text if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]", "", re.sub(r"^the\s+", "", text.strip()))


def identifier(e):
    """The one identifier that decides the journal of an entry."""
    if e.get("doi") and '"' not in e["doi"]:
        return "doi", e["doi"].lower()
    for kind in ("pmcid", "pmid"):
        if e.get(kind):
            return kind, str(e[kind]).lower()
    return None, None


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
    for e in entries.values():
        kind, value = identifier(e)
        if kind:
            terms[(kind, value)] = {"doi": f'DOI:"{value}"', "pmcid": f"PMCID:{value.upper()}",
                                    "pmid": f"(EXT_ID:{value} AND SRC:MED)"}[kind]
    found, failed, real = {}, 0, {}
    cache_file = output + ".cache"
    cache = json.load(open(cache_file)) if os.path.exists(cache_file) else {}
    wanted = list(terms.values())
    for start in range(0, len(wanted), BATCH):
        query = " OR ".join(wanted[start:start + BATCH])
        results = cache.get(query)
        if results is None:
            results = ask(query)
            if results is None:
                failed += 1
                continue
            cache[query] = results = [{k: r.get(k) for k in KEPT} for r in results]
            json.dump(cache, open(cache_file, "w"))
            time.sleep(PAUSE)
        print(f"batch {start // BATCH + 1} of {-(-len(wanted) // BATCH)}", flush=True)
        for r in results:
            j = (r.get("journalInfo") or {}).get("journal") or {}
            jid = str(j["nlmid"]) if str(j.get("nlmid")) in ids else None
            jid = jid or only(issns.get(("nlm", str(j.get("nlmid")))))
            for issn in (j.get("essn"), j.get("issn")):
                jid = jid or only(issns.get(("issn", issn)))
            publisher = ((r.get("bookOrReportDetails") or {}).get("publisher") or "").strip()
            if not jid and r.get("source") == "PPR" and publisher:
                jid = only({k for k in keys.get(fold(publisher), ()) if k.startswith("server:")})
            if r.get("doi") and r.get("pmid"):
                real[r["doi"].lower()] = str(r["pmid"])
            if not jid:
                continue
            for kind, value in (("pmid", r.get("pmid")), ("pmcid", r.get("pmcid")), ("doi", (r.get("doi") or "").lower())):
                if value:
                    found[(kind, str(value).lower())] = jid

    mapping, how = {}, {"europe_pmc": 0, "exact_name": 0, "none": 0}
    unresolved, differs, wrong_pmid = {}, {}, []
    for sid, e in entries.items():
        assert e.get("public") is True
        text = fold(e.get("journalText") or "")
        jid = found.get(identifier(e))
        if jid:
            how["europe_pmc"] += 1
            if text and jid not in keys.get(text, ()):
                differs[sid] = [e["journalText"], jid]
        else:
            jid = only(keys.get(text)) if text else None
            how["exact_name" if jid else "none"] += 1
        if jid:
            mapping[sid] = jid
        else:
            name = e.get("journalText") or "(empty)"
            unresolved[name] = unresolved.get(name, 0) + 1
        pmid = real.get((e.get("doi") or "").lower())
        if pmid and e.get("pmid") and str(e["pmid"]) != pmid:
            wrong_pmid.append(sid)
    json.dump(mapping, open(output, "w"), indent=0, sort_keys=True)
    print(json.dumps({"entries": len(entries), "failedBatches": failed, **how}, indent=1))
    json.dump({"differs": differs, "wrongPmid": wrong_pmid}, open(output + ".check", "w"), indent=1)
    print("journal differs from the entry's own text:", differs)
    print("PMID belongs to another paper:", len(wrong_pmid))
    print("not matched:", sorted(unresolved.items(), key=lambda x: -x[1])[:15])


if __name__ == "__main__":
    main(*sys.argv[1:4])
