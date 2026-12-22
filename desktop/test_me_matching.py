"""Run with python desktop/test_me_matching.py."""
import unittest
from types import SimpleNamespace
from unittest.mock import patch
from biostool import me_rebuild

class MatchingTests(unittest.TestCase):
    def plan(self, names):
        me = SimpleNamespace(version=(11, 8, 50, 1234),
                             version_str="11.8.50.1234", family="CSME",
                             data=bytes(0x200000), mfs_state=lambda: (None, 0))
        with patch.object(me_rebuild, "_db", return_value={"fam": {"CSME": names}}):
            return me_rebuild.rebuild_plan(SimpleNamespace(me=me))

    def test_wrong_sku_not_selected(self):
        p = self.plan(["11.8.50.1234_COR_LP_RGN"])
        self.assertIsNone(p["file_name"])
        self.assertFalse(p["compatibility_verified"])

    def test_nearest_not_selected(self):
        p = self.plan(["11.8.50.1235_CON_LP_RGN"])
        self.assertIsNone(p["file_name"])
        self.assertTrue(p["firmware"]["nearest"])

    def test_exact_candidate_unverified(self):
        p = self.plan(["11.8.50.1234_CON_LP_RGN"])
        self.assertEqual(p["file_name"], "11.8.50.1234_CON_LP_PRD_RGN.bin")
        self.assertEqual(p["match_status"], "unverified_exact_candidate")
        self.assertFalse(p["compatibility_verified"])

if __name__ == "__main__":
    unittest.main()
