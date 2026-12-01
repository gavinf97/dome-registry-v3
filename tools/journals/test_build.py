"""Run with: python3 -m unittest discover -s tools/journals"""

import csv
import hashlib
import io
import json
import os
import tempfile
import unittest
from contextlib import redirect_stdout
from types import SimpleNamespace

import build
from common import journal_key, valid_issn

SERVER_ROWS = [(nlm, f"{name} record", name, "") for _, name, nlm, _ in build.SERVERS if nlm]
ROWS = [
    ("101285081", "PloS one", "PLoS One", "1932-6203"),
    ("2985248R", "Medicine", "Medicine (Baltimore)", "0025-7974"),
    ("101470745", "Medicine", "Medicine (Abingdon)", "1357-3039"),
    ("101664569", "Advanced science (Weinheim)", "Adv Sci (Weinh)", "2198-3844"),
    ("0337243", "Shared one", "Shared 1", "0065-258X"),
    ("0337244", "Shared two", "Shared 2", "0065-258X"),
] + SERVER_ROWS
NAMES = [
    ("PloS one", 10, 9),
    ("PLOS ONE", 3, 2),
    ("Medicine", 5, 4),
    ("Advanced Science", 6, 5),
    ("Advanced Sciences", 2, 1),
    ("Shared three", 2, 1),
    ("Newer journal", 2, 1),
    ("Computational Science \u2013 ICCS 2020", 1, 1),
]
EVIDENCE = {
    "Advanced Science": {"hits": 5, "same": 5, "nlmIds": {}, "issns": {"2198-3844": 5}},
    "Shared three": {"hits": 2, "same": 2, "nlmIds": {}, "issns": {"0065-258X": 2}},
    "Newer journal": {"hits": 3, "same": 3, "nlmIds": {"9875661": 3}, "issns": {"0020-0255": 3}},
    "PLOS ONE": {"hits": 1, "same": 1, "nlmIds": {"101285081": 1}, "issns": {}},
}


class BuildTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        path = lambda name: os.path.join(self.dir.name, name)
        # The builder refuses a short list, so the rest is filled with plain rows.
        filler = [(f"9{i:07d}", f"Filler {i}", f"Fill {i}", "") for i in range(30_000)]
        with open(path("nlm.txt"), "w", encoding="utf-8") as handle:
            for i, name, abbreviation, issn in ROWS + filler:
                handle.write(
                    "-----\nJrId: 1\nJournalTitle: %s\nMedAbbr: %s\nISSN (Print): %s\n"
                    "ISSN (Online): \nIsoAbbr: %s\nNlmId: %s\n"
                    % (name, abbreviation, issn, abbreviation, i)
                )
            handle.write("-----\n")
        with open(path("names.tsv"), "w", encoding="utf-8", newline="") as handle:
            out = csv.writer(handle, delimiter="\t", lineterminator="\n")
            out.writerows([("name", "screened", "positive"), *NAMES])
        with open(path("evidence.json"), "w", encoding="utf-8") as handle:
            json.dump(EVIDENCE, handle)
        self.args = SimpleNamespace(
            nlm=path("nlm.txt"),
            names=path("names.tsv"),
            evidence=path("evidence.json"),
            date="2026-01-01",
            nlm_date=None,
            names_date=None,
            evidence_date=None,
            assets=self.dir.name,
            report_dir=self.dir.name,
            check=False,
        )
        self.path = path
        self.run_build()

    def run_build(self):
        with redirect_stdout(io.StringIO()):
            build.build(self.args)

    def load(self, name):
        with open(self.path(name), encoding="ascii") as handle:
            return json.load(handle)

    def test_rows(self):
        rows = {r[0]: r for r in self.load("journals.v2026-01-01.json")["rows"]}
        self.assertEqual(rows["101285081"][4], ["PLOS ONE"])
        self.assertEqual(rows["101285081"][6], 1)
        self.assertEqual(rows["101664569"][4], ["Advanced Science"])
        self.assertEqual(rows["2985248R"][6], 0)
        self.assertEqual(rows["server:biorxiv"][7], ["101680187"])
        self.assertNotIn("101680187", rows)
        self.assertIn("server:osf", rows)
        self.assertEqual(rows["9875661"][1:4], ["Newer journal", "", ["0020-0255"]])

    def test_observatory_names(self):
        lock = self.load("journals.lock.json")["observatoryNames"]
        file = self.load(lock["file"])
        self.assertEqual(file["version"], "v2026-01-01")
        # The spelling with most screened papers, and only for journals that were matched.
        self.assertEqual(file["names"]["101285081"], "PloS one")
        self.assertEqual(file["names"]["101664569"], "Advanced Science")
        self.assertNotIn("2985248R", file["names"])
        self.assertEqual(lock["names"], len(file["names"]))
        with open(self.path(lock["file"]), "rb") as handle:
            self.assertEqual(hashlib.sha256(handle.read()).hexdigest(), lock["sha256"])

    def test_report(self):
        report = self.load("report.json")
        self.assertEqual(report["added"], [["9875661", "Newer journal", ["0020-0255"]]])
        self.assertEqual([r[0] for r in report["merged"]], ["101285081"])
        self.assertIn("medicine", report["ambiguousKeys"])
        self.assertIn("0065-258X", report["sharedIssns"])
        self.assertEqual([r[0] for r in report["ambiguous"]], ["Medicine"])
        # A similar name with no id joins nothing, and neither does a shared ISSN.
        self.assertEqual(
            {r[0] for r in report["unmatched"]},
            {"Advanced Sciences", "Shared three", "Computational Science \u2013 ICCS 2020"},
        )

    def test_same_inputs_give_the_same_bytes(self):
        before = {n: open(self.path(n), "rb").read() for n in os.listdir(self.dir.name)}
        self.run_build()
        self.assertEqual(
            before, {n: open(self.path(n), "rb").read() for n in os.listdir(self.dir.name)}
        )
        self.args.check = True
        with self.assertRaises(SystemExit) as stop:
            self.run_build()
        self.assertEqual(stop.exception.code, 0)

    def test_keys_and_issns(self):
        self.assertEqual(journal_key("Sādhanā & Co."), "sadhanaandco")
        self.assertTrue(valid_issn("0065-258X"))
        self.assertFalse(valid_issn("1932-6204"))


if __name__ == "__main__":
    unittest.main()
