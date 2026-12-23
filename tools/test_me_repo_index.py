"""Repository metadata regression; no proprietary firmware required."""
import unittest
from build_me_repo_index import parse_database


class IndexTests(unittest.TestCase):
    def test_hash_and_source_preserved(self):
        row = "11.8.50.1234_CON_LP_PRD_RGN_" + "a" * 64
        index = parse_database("*** Converged Security Management Engine (CSME) ***\n" + row)
        self.assertEqual(index["fam"]["CSME"], ["11.8.50.1234_CON_LP_RGN"])
        self.assertEqual(index["hashes"]["CSME/11.8.50.1234_CON_LP_RGN"][0],
                         {"algorithm": "sha256", "digest": "a" * 64})
        self.assertEqual(len(index["provenance"]["source_sha256"]), 64)

    def test_duplicate_names_retain_multiple_hashes(self):
        header = "*** Management Engine (ME) ***\n"
        row = "8.1.1.1_1.5MB_PRD_RGN_"
        index = parse_database(header + row + "a" * 64 + "\n" + row + "b" * 64)
        self.assertEqual(len(index["fam"]["ME"]), 1)
        self.assertEqual(len(index["hashes"]["ME/8.1.1.1_1.5MB_RGN"]), 2)

    def test_non_sha256_digest_not_mislabeled(self):
        index = parse_database("*** Management Engine (ME) ***\n8.1.1.1_1.5MB_PRD_RGN_" + "f" * 32)
        self.assertEqual(index["hashes"]["ME/8.1.1.1_1.5MB_RGN"][0]["algorithm"], "unknown")


if __name__ == "__main__":
    unittest.main()
