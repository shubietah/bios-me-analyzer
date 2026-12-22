"""Run with python desktop/test_me_matching.py."""
import unittest
import json
import hashlib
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

    def test_plan_is_json_serializable(self):
        p = self.plan(["11.8.50.1234_CON_LP_RGN"])
        self.assertEqual(json.loads(json.dumps(p))["file_name"], p["file_name"])

    def test_extracted_not_default(self):
        p = self.plan(["11.8.50.1234_CON_LP_EXTR"])
        self.assertIsNone(p["file_name"])
        self.assertEqual(len(p["firmware"]["exact"]), 1)

    def test_ambiguous_platform_not_default(self):
        p = self.plan(["11.8.50.1234_CON_LP_RGN", "11.8.50.1234_CON_H_RGN"])
        self.assertIsNone(p["file_name"])

    def test_malformed_database_rows_ignored(self):
        for row in ("11.8_CON_LP_RGN", "11.8.50.x_CON_LP_RGN", "11.8.50.1234.5_CON_LP_RGN", "11.8.50.-1_CON_LP_RGN", 123):
            self.assertIsNone(self.plan([row])["file_name"])

    def test_sku_token_cannot_match_prefix(self):
        p = self.plan(["11.8.50.1234_CONFLICT_LP_RGN"])
        self.assertIsNone(p["file_name"])

    def test_unknown_sku_is_not_compatible(self):
        with patch.object(me_rebuild, "sku_token", return_value=(None, None)):
            p = self.plan(["11.8.50.1234_CON_LP_RGN"])
        self.assertIsNone(p["file_name"])
        self.assertFalse(p["firmware"]["exact"][0]["sku_hint_match"])

    def test_download_hash_is_not_compatibility_proof(self):
        candidate = {"hash_records": [{"algorithm": "sha256", "digest": hashlib.sha256(b"test").hexdigest()}]}
        result = me_rebuild.verify_candidate_bytes(candidate, b"test")
        self.assertEqual(result["hash_status"], "match")
        self.assertFalse(result["compatibility_verified"])
        self.assertEqual(me_rebuild.verify_candidate_bytes(candidate, b"other")["hash_status"], "mismatch")
        self.assertEqual(me_rebuild.verify_candidate_bytes({}, b"test")["hash_status"], "unavailable")

if __name__ == "__main__":
    unittest.main()
