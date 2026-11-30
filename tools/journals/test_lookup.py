import unittest

from lookup import identifier


class Identifier(unittest.TestCase):
    def test_the_doi_decides_when_the_pmid_belongs_to_another_paper(self):
        self.assertEqual(identifier({"doi": "10.1000/ABC", "pmid": "1", "pmcid": "PMC2"}), ("doi", "10.1000/abc"))

    def test_other_identifiers_are_used_only_without_a_doi(self):
        self.assertEqual(identifier({"pmid": 1, "pmcid": "PMC2"}), ("pmcid", "pmc2"))
        self.assertEqual(identifier({"doi": None, "pmid": 1}), ("pmid", "1"))
        self.assertEqual(identifier({}), (None, None))


if __name__ == "__main__":
    unittest.main()
