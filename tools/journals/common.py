"""Shared by the journal list tools. Python standard library only."""

import csv
import hashlib
import json
import re
import unicodedata

USER_AGENT = "dome-registry/3 (research software)"
NLM_URL = "https://ftp.ncbi.nlm.nih.gov/pubmed/J_Entrez.txt"
EPMC_URL = "https://www.ebi.ac.uk/europepmc/webservices/rest/search"
OBSERVATORY_URL = "https://observatory.dome-ml.org/api/journals"


def journal_key(name):
    """Lower-case letters and digits only. registry-ws/src/journals/journal-key.ts must agree."""
    text = unicodedata.normalize("NFKD", name)
    text = "".join(c for c in text if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]", "", text.lower().replace("&", "and"))


def valid_issn(value):
    """True when the value has the ISSN form and a correct check digit."""
    if not re.fullmatch(r"\d{4}-\d{3}[\dX]", value or ""):
        return False
    digits = value.replace("-", "")
    total = sum((8 - i) * (10 if c == "X" else int(c)) for i, c in enumerate(digits))
    return total % 11 == 0


def clean(text):
    return re.sub(r"\s+", " ", text or "").strip()


def read_nlm(path):
    """The records of J_Entrez.txt, as dicts with id, name, med, iso and issns."""
    records, fields = [], {}

    def finish():
        if fields.get("NlmId") and fields.get("JournalTitle"):
            issns = [fields.get("ISSN (Print)", ""), fields.get("ISSN (Online)", "")]
            records.append(
                {
                    "id": fields["NlmId"],
                    "name": clean(fields["JournalTitle"]),
                    "med": clean(fields.get("MedAbbr")),
                    "iso": clean(fields.get("IsoAbbr")),
                    "issns": sorted({i for i in issns if valid_issn(i)}),
                    "badIssns": sorted({i for i in issns if i and not valid_issn(i)}),
                }
            )

    with open(path, encoding="utf-8") as handle:
        for line in handle:
            if line.startswith("-----"):
                finish()
                fields = {}
                continue
            label, sep, value = line.rstrip("\n").partition(":")
            if sep:
                fields[label] = value.strip()
    finish()
    return records


def read_names(path):
    """The Observatory names: a list of (name, screened, positive)."""
    with open(path, encoding="utf-8", newline="") as handle:
        rows = csv.reader(handle, delimiter="\t")
        next(rows)
        return [(name, int(screened), int(positive)) for name, screened, positive in rows]


def sha256(path):
    with open(path, "rb") as handle:
        return hashlib.sha256(handle.read()).hexdigest()


def compact(value):
    """JSON with no spare spaces. Non-ASCII is escaped, so the bytes never depend on a locale."""
    return json.dumps(value, ensure_ascii=True, separators=(",", ":"))
